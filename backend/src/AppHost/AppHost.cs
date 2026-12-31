using System.Security.Cryptography;
using Microsoft.Extensions.Configuration;
using NoteSense.AppHost;

var builder = DistributedApplication.CreateBuilder(args);

var installation = LocalInstallation.Open();
var password = builder.AddParameter("database-password", installation.DatabasePassword, secret: true);
var database = builder.AddPostgres("postgres", password: password)
    .WithImageTag("18.3")
    .WithDataVolume("notesense-aspire-postgres")
    .AddDatabase("notesense");
var access = builder.AddParameter("journal-access", installation.JournalAccess, secret: true);
var secret = builder.AddParameter("journal-secret", installation.JournalSecret, secret: true);
var journal = builder.AddContainer("journal", "rustfs/rustfs", "1.1.0")
    .WithVolume("notesense-aspire-journal", "/data")
    .WithEnvironment("RUSTFS_ACCESS_KEY", access)
    .WithEnvironment("RUSTFS_SECRET_KEY", secret)
    .WithEnvironment("RUSTFS_CONSOLE_ENABLE", "false")
    .WithHttpEndpoint(targetPort: 9000)
    .WithHttpHealthCheck("/health");

var converterSecret = builder.AddParameter("converter-secret", Convert.ToHexString(RandomNumberGenerator.GetBytes(20)), secret: true);
var converter = builder.AddDotnetProject("converter", "../Converter.Cli/Converter.Cli.csproj")
    .WithEnvironment("NOTESENSE_CONVERTER_SECRET", converterSecret)
    .WithHttpEndpoint()
    .WithHttpHealthCheck("/live");

var directory = builder.AddJavaScriptApp("directory", "../../../integration", "dev:directory")
    .WithPnpm(installArgs: ["--frozen-lockfile"])
    .WithHttpEndpoint(env: "PORT")
    .WithHttpHealthCheck("/.well-known/openid-configuration");
directory.WithEnvironment("NOTESENSE_TEST_ISSUER", directory.GetEndpoint("http"));

var setup = builder.AddDotnetProject("setup", "../Maintenance.Cli/Maintenance.Cli.csproj")
    .WithArgs("setup")
    .WithEnvironment("NOTESENSE_TEST_STORE", "1")
    // Sam's Dynamics group in the local directory.
    .WithEnvironment("NOTESENSE_SAMPLE_GROUP", "11111111-1111-4111-8111-111111111111")
    .WaitFor(database)
    .WaitFor(journal);

var api = builder.AddDotnetProject("api", "../Api/Api.csproj")
    .WithHttpEndpoint()
    .WithHttpHealthCheck("/api/v2/health")
    .WithEnvironment("NOTESENSE_PROTECTION_PEM", LocalInstallation.CertificatePath)
    .WithEnvironment("NOTESENSE_TEST_ISSUER", directory.GetEndpoint("http"))
    .WithEnvironment("NOTESENSE_CLIENT_ID", "55555555-5555-4555-8555-555555555555")
    .WithEnvironment("NOTESENSE_CLIENT_SECRET", "integration-secret")
    .WithEnvironment("NOTESENSE_AUDIENCE", "44444444-4444-4444-8444-444444444444")
    .WaitForCompletion(setup)
    .WaitFor(directory);

foreach (var project in new[] { setup, api })
{
    project.WithEnvironment("NOTESENSE_DEVELOPMENT", "1")
        .WithEnvironment("NOTESENSE_CONVERTER_URL", converter.GetEndpoint("http"))
        .WithEnvironment("NOTESENSE_CONVERTER_SECRET", converterSecret)
        .WithEnvironment("NOTESENSE_DATABASE", $"{database.Resource.ConnectionStringExpression};SSL Mode=Disable")
        .WithEnvironment("NOTESENSE_TENANT", "22222222-2222-4222-8222-222222222222")
        .WithEnvironment("NOTESENSE_LINEAGE", installation.Lineage.ToString())
        .WithEnvironment("NOTESENSE_EPOCH", installation.Epoch.ToString())
        .WithEnvironment("NOTESENSE_JOURNAL_ENDPOINT", journal.GetEndpoint("http"))
        .WithEnvironment("NOTESENSE_JOURNAL_BUCKET", "test-notesense")
        .WithEnvironment("NOTESENSE_JOURNAL_ACCESS", access)
        .WithEnvironment("NOTESENSE_JOURNAL_SECRET", secret)
        .WaitFor(converter);
}

// Keep the browser origin stable across runs so local IndexedDB pages stay accessible.
var web = builder.AddViteApp("web", "../../../web")
    .WithEndpoint("http", endpoint => endpoint.Port = builder.Configuration.GetValue("WebPort", 5174))
    .WithPnpm(installArgs: ["--frozen-lockfile"])
    .WithEnvironment("NOTESENSE_API_URL", api.GetEndpoint("http"))
    .WithHttpHealthCheck("/")
    .WaitFor(api);
api.WithEnvironment("NOTESENSE_ORIGIN", web.GetEndpoint("http"));

await builder.Build().RunAsync();
