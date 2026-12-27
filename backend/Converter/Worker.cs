using System.Diagnostics;
using System.Reflection;

namespace NoteSense.Conversion;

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
        catch (Fault e)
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
        start.Environment["DOTNET_EnableDiagnostics"] = "0";
        start.Environment["DOTNET_GCHeapHardLimit"] = "30000000";
        start.Environment["DOTNET_gcServer"] = "0";
        if (Path.GetFileNameWithoutExtension(start.FileName) == "dotnet")
            start.ArgumentList.Add(Assembly.GetExecutingAssembly().Location);
        start.ArgumentList.Add("worker");
        start.ArgumentList.Add(format);
        using var process = Process.Start(start) ?? throw new Fault("unavailable");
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
                throw new Fault(error["code"].Key(), 422, "file");
            }
            return Results.Bytes(result, "application/json");
        }
        finally
        {
            if (!process.HasExited)
            {
                process.Kill(entireProcessTree: true);
                await process.WaitForExitAsync();
            }
        }
    }
}
