using System.Net;
using System.Text;
using Amazon.Runtime;
using Amazon.S3;
using Amazon.S3.Model;

namespace NoteSense;

public sealed record Stored(string Value, string Tag);

public interface IJournalStore
{
    Task CheckVersioning(CancellationToken token);
    Task<Stored?> Read(string path, CancellationToken token);
    // No tag means create-only. An existing object must never be overwritten unconditionally.
    Task<bool> Write(string path, string value, string? tag, CancellationToken token);
}

public sealed class S3Journal(IAmazonS3 client, string bucket, string prefix) : IJournalStore, IDisposable
{
    public static S3Journal Load(bool development)
    {
        var endpoint = new Uri(Installation.Setting("JOURNAL_ENDPOINT"));
        Require(endpoint.Scheme == "https" || (development && endpoint.Scheme == "http" && endpoint.IsLoopback), "forbidden");
        Require(endpoint.UserInfo == "" && endpoint.AbsolutePath == "/" && endpoint.Query == "");
        var config = new AmazonS3Config
        {
            ServiceURL = endpoint.GetLeftPart(UriPartial.Authority),
            ForcePathStyle = true,
            AuthenticationRegion = Installation.Optional("JOURNAL_REGION") ?? "us-east-1",
            MaxErrorRetry = 1,
            Timeout = TimeSpan.FromSeconds(12)
        };
        var access = Installation.Optional("JOURNAL_ACCESS");
        var s3 = access == null ? new AmazonS3Client(config) :
            new AmazonS3Client(new BasicAWSCredentials(access, Installation.Setting("JOURNAL_SECRET")), config);
        return new S3Journal(s3, Installation.Setting("JOURNAL_BUCKET"), Id(Installation.Optional("JOURNAL_PREFIX") ?? "notesense"));
    }

    public async Task CreateDisposableBucket(CancellationToken token)
    {
        Require(Installation.Optional("TEST_STORE") == "1" && bucket.StartsWith("test-", StringComparison.Ordinal)
            && new Uri(client.Config.ServiceURL).IsLoopback, "forbidden");
        if (!await Amazon.S3.Util.AmazonS3Util.DoesS3BucketExistV2Async(client, bucket))
            await client.PutBucketAsync(new PutBucketRequest { BucketName = bucket }, token);
        await client.PutBucketVersioningAsync(new PutBucketVersioningRequest
        {
            BucketName = bucket,
            VersioningConfig = new S3BucketVersioningConfig { Status = VersionStatus.Enabled }
        }, token);
    }

    public async Task CheckVersioning(CancellationToken token)
    {
        var versioning = await client.GetBucketVersioningAsync(new GetBucketVersioningRequest { BucketName = bucket }, token);
        Require(versioning.VersioningConfig.Status == VersionStatus.Enabled, "unavailable");
    }

    public async Task<Stored?> Read(string path, CancellationToken token)
    {
        try
        {
            using var response = await client.GetObjectAsync(bucket, prefix + "/" + path, token);
            Require(response.ContentLength is > 0 and <= Journal.MaxBytes && !string.IsNullOrEmpty(response.ETag), "unavailable");
            var data = new byte[response.ContentLength];
            await response.ResponseStream.ReadExactlyAsync(data, token);
            return new(new UTF8Encoding(false, true).GetString(data), response.ETag);
        }
        catch (AmazonS3Exception e) when (e.StatusCode == HttpStatusCode.NotFound && e.ErrorCode != "NoSuchBucket")
        {
            return null;
        }
    }

    public async Task<bool> Write(string path, string value, string? tag, CancellationToken token)
    {
        var put = new PutObjectRequest
        {
            BucketName = bucket,
            Key = prefix + "/" + path,
            ContentBody = value,
            ContentType = "application/json",
            IfNoneMatch = tag == null ? "*" : null,
            IfMatch = tag
        };
        try { await client.PutObjectAsync(put, token); return true; }
        catch (AmazonS3Exception e) when (e.StatusCode is HttpStatusCode.PreconditionFailed or HttpStatusCode.Conflict)
        {
            return false;
        }
    }

    public void Dispose() => client.Dispose();
}
