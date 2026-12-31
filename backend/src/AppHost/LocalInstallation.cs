using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Text.Json;

namespace NoteSense.AppHost;

internal sealed record LocalInstallation(Guid Lineage, Guid Epoch, string DatabasePassword, string JournalAccess, string JournalSecret)
{
    private static readonly string Root = GetRoot();
    private const string Settings = "installation.json";
    private const string Certificate = "protection.pem";

    internal static string CertificatePath => Path.Combine(Root, Certificate);

    private static string GetRoot()
    {
        var directory = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData, Environment.SpecialFolderOption.Create);
        if (!Path.IsPathFullyQualified(directory))
            throw new InvalidOperationException("No local application data directory is available for Aspire credentials.");
        return Path.Combine(directory, "NoteSense", "Aspire");
    }

    internal static LocalInstallation Open()
    {
        if (!Directory.Exists(Root)) Create();

        // The database key ring cannot be decrypted with a replacement certificate.
        if (!File.Exists(CertificatePath) || !File.Exists(Path.Combine(Root, Settings)))
            throw new InvalidDataException($"Incomplete Aspire installation. Restore the original files in {Root}.");

        return JsonSerializer.Deserialize<LocalInstallation>(File.ReadAllText(Path.Combine(Root, Settings)))
            ?? throw new InvalidDataException($"Invalid Aspire installation in {Root}.");
    }

    private static void Create()
    {
        // Publish the identity and its private key together, even if startup is interrupted.
        var staging = Root + "-" + Path.GetRandomFileName();
        if (OperatingSystem.IsWindows()) Directory.CreateDirectory(staging);
        else Directory.CreateDirectory(staging, UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute);

        try
        {
            static string Secret() => Convert.ToHexString(RandomNumberGenerator.GetBytes(20));
            var installation = new LocalInstallation(Guid.NewGuid(), Guid.NewGuid(), Secret(), Secret(), Secret());
            File.WriteAllText(Path.Combine(staging, Settings), JsonSerializer.Serialize(installation));

            using var key = RSA.Create(2048);
            var request = new CertificateRequest("CN=NoteSense local", key, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);
            var now = DateTimeOffset.UtcNow;
            using var certificate = request.CreateSelfSigned(now.AddMinutes(-1), now.AddYears(10));
            File.WriteAllText(Path.Combine(staging, Certificate),
                certificate.ExportCertificatePem() + Environment.NewLine + key.ExportPkcs8PrivateKeyPem());
            Directory.Move(staging, Root);
        }
        finally
        {
            if (Directory.Exists(staging)) Directory.Delete(staging, recursive: true);
        }
    }
}
