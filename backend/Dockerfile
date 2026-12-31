FROM mcr.microsoft.com/dotnet/sdk:10.0.302@sha256:72dd743782f2ae7e5476fd64f6a460045e3998dc862218b80e6944cba79a01b0 AS build
WORKDIR /src/backend
COPY backend/global.json backend/NoteSense.slnx backend/NuGet.Config backend/*.props ./
COPY backend/Contracts/*.csproj backend/Contracts/packages.lock.json ./Contracts/
COPY backend/Api/*.csproj backend/Api/packages.lock.json ./Api/
COPY backend/Repository/*.csproj backend/Repository/packages.lock.json ./Repository/
COPY backend/Converter/*.csproj backend/Converter/packages.lock.json ./Converter/
COPY backend/Maintenance/*.csproj backend/Maintenance/packages.lock.json ./Maintenance/
COPY backend/Tests/*.csproj backend/Tests/packages.lock.json ./Tests/
COPY backend/Benchmark/*.csproj backend/Benchmark/packages.lock.json ./Benchmark/
RUN dotnet restore --locked-mode
COPY backend/ ./

FROM build AS verify
COPY web/tests/fixtures/ /src/web/tests/fixtures/
RUN dotnet build -c Release --no-restore
RUN --network=none dotnet test -c Release --no-build --filter FullyQualifiedName~ConversionTests

FROM build AS publish-converter
RUN dotnet publish Converter -c Release --no-restore -o /out -p:UseAppHost=false
FROM build AS publish-api
RUN dotnet publish Api -c Release --no-restore -o /out -p:UseAppHost=false
FROM build AS publish-job
RUN dotnet publish Maintenance -c Release --no-restore -o /out -p:UseAppHost=false

FROM mcr.microsoft.com/dotnet/aspnet:10.0@sha256:482bca7e7729e4a3231f67968b91a9ae167943e8d9f1c9b3e8f4ec0216c3afeb AS web
WORKDIR /app
ENV ASPNETCORE_HTTP_PORTS=8080 DOTNET_EnableDiagnostics=0
USER $APP_UID

FROM web AS converter
COPY --from=publish-converter /out/ ./
ENTRYPOINT ["dotnet","NoteSense.Converter.dll"]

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
ENTRYPOINT ["dotnet","NoteSense.Maintenance.dll"]
