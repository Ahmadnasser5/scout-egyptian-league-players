using System.Text.Json;

var builder = WebApplication.CreateBuilder(args);
var port = Environment.GetEnvironmentVariable("PORT") ?? "5000";
builder.WebHost.UseUrls($"http://0.0.0.0:{port}");
var dataDirectory = Path.GetFullPath(builder.Configuration["DataDirectory"]
    ?? Path.Combine(builder.Environment.ContentRootPath, "..", "data", "latest"));

builder.Services.AddCors(options => options.AddDefaultPolicy(policy =>
    policy.WithOrigins(builder.Configuration.GetSection("Cors:Origins").Get<string[]>() ?? ["http://localhost:5173"])
        .AllowAnyHeader().AllowAnyMethod()));

var app = builder.Build();
app.UseCors();

app.MapGet("/api/health", () => Results.Ok(new { status = "ok" }));
app.MapGet("/api/meta", () => ReadJson("meta.json"));
app.MapGet("/api/players", (string? search, string? team, string? role, int page = 1, int pageSize = 50) =>
{
    using var doc = Load("players.json");
    var rows = doc.RootElement.EnumerateArray().Where(p =>
        (string.IsNullOrWhiteSpace(search) || Contains(p, "name", search) || Contains(p, "team", search)) &&
        (string.IsNullOrWhiteSpace(team) || string.Equals(GetString(p, "team"), team, StringComparison.OrdinalIgnoreCase)) &&
        (string.IsNullOrWhiteSpace(role) || string.Equals(GetString(p, "role"), role, StringComparison.OrdinalIgnoreCase)));
    var result = rows.OrderByDescending(p => GetNumber(p, "minutes")).Select(p => p.Clone()).ToArray();
    page = Math.Max(1, page); pageSize = Math.Clamp(pageSize, 1, 500);
    return Results.Ok(new { total = result.Length, page, pageSize, items = result.Skip((page - 1) * pageSize).Take(pageSize) });
});
app.MapGet("/api/players/{id}", (string id) =>
{
    using var doc = Load("players.json");
    var player = doc.RootElement.EnumerateArray().FirstOrDefault(p => string.Equals(GetString(p, "id"), id, StringComparison.OrdinalIgnoreCase));
    return player.ValueKind == JsonValueKind.Undefined ? Results.NotFound() : Results.Json(player.Clone());
});
app.MapGet("/api/teams", () =>
{
    using var doc = Load("players.json");
    return Results.Ok(doc.RootElement.EnumerateArray().Select(p => GetString(p, "team")).Where(s => !string.IsNullOrWhiteSpace(s)).Distinct().Order().ToArray());
});
app.MapGet("/api/leaderboards", () =>
{
    using var doc = Load("players.json");
    var players = doc.RootElement.EnumerateArray().ToArray();
    return Results.Ok(new {
        topRated = players.OrderByDescending(p => GetNumber(p, "rating", "actual")).Take(10).Select(p => p.Clone()).ToArray(),
        topScorers = players.OrderByDescending(p => GetNumber(p, "features", "goals_p90")).Take(10).Select(p => p.Clone()).ToArray(),
        mostCreative = players.OrderByDescending(p => GetNumber(p, "features", "xa_p90")).Take(10).Select(p => p.Clone()).ToArray()
    });
});

app.Run();

IResult ReadJson(string file)
{
    try { using var doc = Load(file); return Results.Json(doc.RootElement.Clone()); }
    catch (FileNotFoundException) { return Results.Problem($"Dataset file not found: {file}", statusCode: 503); }
}
JsonDocument Load(string file) => JsonDocument.Parse(File.ReadAllText(Path.Combine(dataDirectory, file)));
static string? GetString(JsonElement element, params string[] path)
{
    foreach (var key in path) { if (!element.TryGetProperty(key, out element)) return null; }
    return element.ValueKind == JsonValueKind.String ? element.GetString() : null;
}
static double GetNumber(JsonElement element, params string[] path)
{
    foreach (var key in path) { if (!element.TryGetProperty(key, out element)) return 0; }
    return element.ValueKind == JsonValueKind.Number ? element.GetDouble() : 0;
}
static bool Contains(JsonElement element, string key, string text) =>
    (GetString(element, key) ?? "").Contains(text, StringComparison.OrdinalIgnoreCase);
