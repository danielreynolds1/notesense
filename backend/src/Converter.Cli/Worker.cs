using System.Diagnostics;
using System.Reflection;
using System.Runtime.InteropServices;

namespace NoteSense.Converter.Cli;

internal static class Worker
{
    public static async Task<int> Run(string format)
    {
        try
        {
            var source = await Bounded.Read(Console.OpenStandardInput(), Converted.MaxSourceBytes, default);
            var report = ReportConverter.Convert(source, format);
            var bytes = JsonSerializer.SerializeToUtf8Bytes(report, Converted.Strict);
            Require(bytes.Length <= Converted.MaxOutput, "output", 422, "file");
            await Console.OpenStandardOutput().WriteAsync(bytes);
            return 0;
        }
        catch (ProtocolException e)
        {
            await Console.OpenStandardOutput().WriteAsync(JsonSerializer.SerializeToUtf8Bytes(new { code = e.Code, field = "file" }));
            return 2;
        }
    }

    public static async Task<IResult> Execute(string format, byte[] bytes, CancellationToken token)
    {
        var start = new ProcessStartInfo(Environment.ProcessPath!)
        {
            RedirectStandardInput = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            UseShellExecute = false
        };
        // No inherited credentials or request-controlled arguments. Untrusted
        // bytes go through stdin. The child cannot outlive timeout or disconnect.
        start.Environment.Clear();
        // A framework-dependent apphost needs the runtime path for per-user .NET installs.
        var root = Environment.GetEnvironmentVariable($"DOTNET_ROOT_{RuntimeInformation.ProcessArchitecture.ToString().ToUpperInvariant()}")
            ?? Environment.GetEnvironmentVariable("DOTNET_ROOT");
        if (root != null) start.Environment["DOTNET_ROOT"] = root;
        start.Environment["DOTNET_EnableDiagnostics"] = "0";
        start.Environment["DOTNET_GCHeapHardLimit"] = "30000000";
        start.Environment["DOTNET_gcServer"] = "0";
        if (Path.GetFileNameWithoutExtension(start.FileName) == "dotnet")
            start.ArgumentList.Add(Assembly.GetExecutingAssembly().Location);
        start.ArgumentList.Add("worker");
        start.ArgumentList.Add(format);
        using var process = Process.Start(start) ?? throw new ProtocolException("unavailable");
        try
        {
            var drain = process.StandardError.BaseStream.CopyToAsync(Stream.Null, token);
            await process.StandardInput.BaseStream.WriteAsync(bytes, token);
            process.StandardInput.Close();
            var result = await Bounded.Read(process.StandardOutput.BaseStream, Converted.MaxOutput, token);
            await process.WaitForExitAsync(token);
            await drain;
            Require(result.Length > 0 && process.ExitCode is 0 or 2, "unavailable");
            if (process.ExitCode == 2)
            {
                var error = Parse(result).Fields("code field");
                throw new ProtocolException(error["code"].Key(), 422, "file");
            }
            return Results.Bytes(result, "application/json");
        }
        finally
        {
            if (!process.HasExited)
            {
                process.Kill(entireProcessTree: true);
                // Reap the child even when the request was cancelled.
                await process.WaitForExitAsync(CancellationToken.None);
            }
        }
    }
}
