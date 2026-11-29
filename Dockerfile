FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY api/ ./api/
RUN dotnet publish api/api.csproj -c Release -o /out

FROM mcr.microsoft.com/dotnet/aspnet:10.0
WORKDIR /app
COPY --from=build /out ./
COPY data/latest ./data/latest
ENV ASPNETCORE_URLS=http://+:8080
ENV DataDirectory=/app/data/latest
EXPOSE 8080
ENTRYPOINT ["dotnet", "api.dll"]
