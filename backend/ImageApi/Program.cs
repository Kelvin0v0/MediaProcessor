using ImageApi.Services;
using System.Diagnostics;
using System.Net.Sockets;
using System.Text.Json;

LoadDotEnvIfPresent();

var builder = WebApplication.CreateBuilder(args);

var storagePath = builder.Configuration["IMAGE_STORAGE_PATH"];
if (string.IsNullOrWhiteSpace(storagePath))
{
    storagePath = Path.Combine(builder.Environment.ContentRootPath, "storage");
}

builder.Services.AddSingleton(new ImageStorage(storagePath));

builder.Services.AddCors(options =>
{
    options.AddPolicy("frontend", policy =>
    {
        policy.AllowAnyOrigin()
            .AllowAnyHeader()
            .AllowAnyMethod();
    });
});

builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen();
builder.WebHost.UseUrls("http://0.0.0.0:8080");
var app = builder.Build();

app.UseCors("frontend");

if (app.Environment.IsDevelopment())
{
    StartViteDevServerIfNeeded(builder.Environment.ContentRootPath);
    app.UseSwagger();
    app.UseSwaggerUI();

    app.MapGet("/", () => Results.Redirect("http://localhost:5173"));
    app.MapFallback(() => Results.Redirect("http://localhost:5173"));
}
else
{
    app.UseDefaultFiles();
    app.UseStaticFiles();
}

app.MapPost("/api/images", async (HttpRequest request, ImageStorage storage, CancellationToken ct) =>
{
    if (!request.HasFormContentType)
    {
        return Results.BadRequest("Expected multipart/form-data.");
    }

    var form = await request.ReadFormAsync(ct);
    var file = form.Files.GetFile("file");

    if (file is null || file.Length == 0)
    {
        return Results.BadRequest("File is required.");
    }

    var path = form.TryGetValue("path", out var pathValues) ? pathValues.ToString() : null;
    var filetype = form.TryGetValue("filetype", out var typeValues) ? typeValues.ToString() : null;

    try
    {
        var result = await storage.SaveAsync(file, path, ct);
        var baseUrl = $"{request.Scheme}://{request.Host}";
        var queryParts = new List<string>();
        if (!string.IsNullOrWhiteSpace(path))
        {
            queryParts.Add($"path={Uri.EscapeDataString(path)}");
        }
        if (!string.IsNullOrWhiteSpace(filetype))
        {
            queryParts.Add($"filetype={Uri.EscapeDataString(filetype)}");
        }
        var query = queryParts.Count > 0 ? $"?{string.Join("&", queryParts)}" : "";
        var imageUrl = $"{baseUrl}/api/images/{result.Id}{query}";
        var srcUrl = $"{baseUrl}/api/images/{result.Id}/src{query}";
        var dataUrl = $"{baseUrl}/api/images/{result.Id}/dataurl{query}";
        return Results.Ok(new
        {
            id = result.Id,
            contentType = result.Metadata.ContentType,
            storedPath = result.StorageDirectory,
            imageUrl,
            srcUrl,
            dataUrl
        });
    }
    catch (InvalidOperationException ex)
    {
        return Results.BadRequest(ex.Message);
    }
});

app.MapGet("/api/images", async (HttpRequest request, string? path, ImageStorage storage, CancellationToken ct) =>
{
    try
    {
        var directory = storage.ResolveDirectory(path);
        if (!Directory.Exists(directory))
        {
            return Results.Ok(Array.Empty<object>());
        }

        var baseUrl = $"{request.Scheme}://{request.Host}";
        var query = string.IsNullOrWhiteSpace(path) ? "" : $"?path={Uri.EscapeDataString(path)}";
        var items = new List<object>();

        foreach (var metaPath in Directory.EnumerateFiles(directory, "*.json").OrderByDescending(File.GetLastWriteTimeUtc))
        {
            ct.ThrowIfCancellationRequested();

            var id = Path.GetFileNameWithoutExtension(metaPath);
            var dataPath = Path.Combine(directory, $"{id}.gz");
            if (!File.Exists(dataPath))
            {
                continue;
            }

            var json = await File.ReadAllTextAsync(metaPath, ct);
            var metadata = JsonSerializer.Deserialize<ImageMetadata>(json);
            if (metadata is null)
            {
                continue;
            }

            items.Add(new
            {
                id,
                originalFileName = metadata.OriginalFileName,
                contentType = metadata.ContentType,
                uploadedAtUtc = metadata.UploadedAtUtc,
                srcUrl = $"{baseUrl}/api/images/{id}/src{query}",
                dataUrl = $"{baseUrl}/api/images/{id}/dataurl{query}"
            });
        }

        return Results.Ok(items);
    }
    catch (InvalidOperationException ex)
    {
        return Results.BadRequest(ex.Message);
    }
});

app.MapGet("/api/images/{id}", async (string id, string? path, ImageStorage storage, CancellationToken ct) =>
{
    try
    {
        var result = await storage.ReadAsync(id, path, ct);
        if (result is null)
        {
            return Results.NotFound("Image not found.");
        }

        return Results.File(result.Data, result.Metadata.ContentType, result.Metadata.OriginalFileName);
    }
    catch (InvalidOperationException ex)
    {
        return Results.BadRequest(ex.Message);
    }
});

app.MapGet("/api/images/{id}/src", async (string id, string? path, string? filetype, ImageStorage storage, CancellationToken ct) =>
{
    try
    {
        var result = await storage.ReadAsync(id, path, ct);
        if (result is null)
        {
            return Results.NotFound("Image not found.");
        }

        var contentType = ResolveContentType(filetype, result.Metadata.ContentType);
        return Results.File(result.Data, contentType, result.Metadata.OriginalFileName);
    }
    catch (InvalidOperationException ex)
    {
        return Results.BadRequest(ex.Message);
    }
});

app.MapGet("/api/images/{id}/base64", async (string id, string? path, string? filetype, ImageStorage storage, CancellationToken ct) =>
{
    try
    {
        var result = await storage.ReadAsync(id, path, ct);
        if (result is null)
        {
            return Results.NotFound("Image not found.");
        }

        var bytes = result.Data.ToArray();
        var base64 = Convert.ToBase64String(bytes);
        return Results.Text(base64, "text/plain");
    }
    catch (InvalidOperationException ex)
    {
        return Results.BadRequest(ex.Message);
    }
});

app.MapGet("/api/images/{id}/dataurl", async (string id, string? path, string? filetype, ImageStorage storage, CancellationToken ct) =>
{
    try
    {
        var result = await storage.ReadAsync(id, path, ct);
        if (result is null)
        {
            return Results.NotFound("Image not found.");
        }

        var contentType = ResolveContentType(filetype, result.Metadata.ContentType);

        var bytes = result.Data.ToArray();
        var base64 = Convert.ToBase64String(bytes);
        var dataUrl = $"data:{contentType};base64,{base64}";
        return Results.Text(dataUrl, "text/plain");
    }
    catch (InvalidOperationException ex)
    {
        return Results.BadRequest(ex.Message);
    }
});

app.MapGet("/api/config", (IConfiguration config) =>
{
    var retrieveById = string.Equals(config["RETRIEVE_BY_ID"], "true", StringComparison.OrdinalIgnoreCase);
    return Results.Ok(new { retrieveById });
});

app.MapGet("/api/health", () => Results.Ok(new { status = "ok" }));

app.Run();

static string ResolveContentType(string? filetype, string fallback)
{
    if (string.IsNullOrWhiteSpace(filetype))
    {
        return fallback;
    }

    var value = filetype.Trim();
    if (value.Contains('/'))
    {
        return value;
    }

    return value.ToLowerInvariant() switch
    {
        "jpg" or "jpeg" => "image/jpeg",
        "png" => "image/png",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "bmp" => "image/bmp",
        _ => fallback
    };
}

static void StartViteDevServerIfNeeded(string contentRoot)
{
    const int vitePort = 5173;
    if (IsPortOpen("127.0.0.1", vitePort))
    {
        return;
    }

    var frontendPath = Path.GetFullPath(Path.Combine(contentRoot, "..", "..", "frontend"));
    if (!Directory.Exists(frontendPath))
    {
        return;
    }

    var startInfo = new ProcessStartInfo
    {
        FileName = "npm",
        Arguments = "run dev -- --host --port 5173",
        WorkingDirectory = frontendPath,
        UseShellExecute = true,
        CreateNoWindow = true
    };

    try
    {
        Process.Start(startInfo);
    }
    catch
    {
        // Ignore: frontend can be started manually if npm is unavailable.
    }
}

static bool IsPortOpen(string host, int port)
{
    try
    {
        using var client = new TcpClient();
        var result = client.BeginConnect(host, port, null, null);
        var success = result.AsyncWaitHandle.WaitOne(TimeSpan.FromMilliseconds(200));
        if (!success)
        {
            return false;
        }
        client.EndConnect(result);
        return true;
    }
    catch
    {
        return false;
    }
}

static void LoadDotEnvIfPresent()
{
    var basePath = AppContext.BaseDirectory;
    var envPath = Path.Combine(basePath, ".env");
    if (!File.Exists(envPath))
    {
        envPath = Path.Combine(Directory.GetCurrentDirectory(), ".env");
    }

    if (!File.Exists(envPath))
    {
        return;
    }

    foreach (var line in File.ReadAllLines(envPath))
    {
        var trimmed = line.Trim();
        if (string.IsNullOrWhiteSpace(trimmed) || trimmed.StartsWith('#'))
        {
            continue;
        }

        var separatorIndex = trimmed.IndexOf('=');
        if (separatorIndex <= 0)
        {
            continue;
        }

        var key = trimmed[..separatorIndex].Trim();
        var value = trimmed[(separatorIndex + 1)..].Trim();
        if (string.IsNullOrWhiteSpace(key) || Environment.GetEnvironmentVariable(key) is not null)
        {
            continue;
        }

        Environment.SetEnvironmentVariable(key, value);
    }
}
