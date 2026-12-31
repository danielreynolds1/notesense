FROM mcr.microsoft.com/dotnet/sdk:10.0.302@sha256:72dd743782f2ae7e5476fd64f6a460045e3998dc862218b80e6944cba79a01b0 AS build
WORKDIR /src/backend
COPY backend/global.json backend/NoteSense.slnx backend/NuGet.Config backend/*.props ./
COPY backend/src/Api/*.csproj ./src/Api/
COPY backend/src/Converter.Cli/*.csproj ./src/Converter.Cli/
COPY backend/src/Domain/*.csproj ./src/Domain/
COPY backend/src/Infrastructure/*.csproj ./src/Infrastructure/
COPY backend/src/Interfaces/*.csproj ./src/Interfaces/
COPY backend/src/Maintenance.Cli/*.csproj ./src/Maintenance.Cli/
COPY backend/tests/Directory.Build.props ./tests/
COPY backend/benchmarks/Benchmark/*.csproj ./benchmarks/Benchmark/
COPY backend/tests/Api.Tests/*.csproj ./tests/Api.Tests/
COPY backend/tests/Converter.Cli.Tests/*.csproj ./tests/Converter.Cli.Tests/
COPY backend/tests/Domain.Tests/*.csproj ./tests/Domain.Tests/
COPY backend/tests/Infrastructure.Tests/*.csproj ./tests/Infrastructure.Tests/
COPY backend/tests/Interfaces.Tests/*.csproj ./tests/Interfaces.Tests/
COPY backend/tests/Maintenance.Cli.Tests/*.csproj ./tests/Maintenance.Cli.Tests/
# The local AppHost requires the Aspire CLI bundle and is never deployed.
RUN dotnet sln NoteSense.slnx remove src/AppHost/AppHost.csproj && dotnet restore
COPY backend/.editorconfig ./
COPY backend/src/ ./src/
COPY backend/benchmarks/ ./benchmarks/
COPY backend/tests/ ./tests/

FROM build AS verify
COPY web/tests/fixtures/ /src/web/tests/fixtures/
RUN dotnet build -c Release --no-restore
RUN --network=none dotnet test tests/Converter.Cli.Tests -c Release --no-build

FROM build AS publish-converter
RUN dotnet publish src/Converter.Cli -c Release --no-restore -o /out -p:UseAppHost=false
FROM build AS publish-api
RUN dotnet publish src/Api -c Release --no-restore -o /out -p:UseAppHost=false
FROM build AS publish-job
RUN dotnet publish src/Maintenance.Cli -c Release --no-restore -o /out -p:UseAppHost=false

FROM mcr.microsoft.com/dotnet/aspnet:10.0@sha256:482bca7e7729e4a3231f67968b91a9ae167943e8d9f1c9b3e8f4ec0216c3afeb AS web
WORKDIR /app
ENV ASPNETCORE_HTTP_PORTS=8080 DOTNET_EnableDiagnostics=0
USER $APP_UID

FROM web AS converter
COPY --from=publish-converter /out/ ./
ENTRYPOINT ["dotnet","NoteSense.Converter.Cli.dll"]

FROM web AS api
COPY --from=publish-api /out/ ./
COPY web/dist/ ./editor/
ENV NOTESENSE_WEB_ROOT=/app/editor
ENTRYPOINT ["dotnet","NoteSense.Api.dll"]

FROM mcr.microsoft.com/dotnet/runtime:10.0@sha256:5248d1fe87c7a74753b99db96a1509850cd22329285e614a2b58a21956ab785d AS maintenance
WORKDIR /app
ENV DOTNET_EnableDiagnostics=0
COPY --from=publish-job /out/ ./
USER $APP_UID
ENTRYPOINT ["dotnet","NoteSense.Maintenance.Cli.dll"]
