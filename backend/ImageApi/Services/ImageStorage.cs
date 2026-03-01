using System.IO.Compression;
using System.Text.Json;

namespace ImageApi.Services;

public sealed class ImageStorage
{
    private readonly string _basePath;

    public ImageStorage(string basePath)
    {
        _basePath = Path.GetFullPath(basePath);
    }

    public string BasePath => _basePath;

    public string ResolveDirectory(string? requestedPath)
    {
        if (string.IsNullOrWhiteSpace(requestedPath))
        {
            return _basePath;
        }

        string resolved;
        if (Path.IsPathRooted(requestedPath))
        {
            resolved = Path.GetFullPath(requestedPath);
        }
        else
        {
            resolved = Path.GetFullPath(Path.Combine(_basePath, requestedPath));
        }

        if (!resolved.StartsWith(_basePath, StringComparison.OrdinalIgnoreCase))
        {
            throw new InvalidOperationException("Requested path must be within the base storage folder.");
        }

        return resolved;
    }

    public async Task<ImageSaveResult> SaveAsync(IFormFile file, string? requestedPath, CancellationToken cancellationToken)
    {
        var directory = ResolveDirectory(requestedPath);
        Directory.CreateDirectory(directory);

        var id = Guid.NewGuid().ToString("N");
        var dataPath = Path.Combine(directory, $"{id}.gz");
        var metaPath = Path.Combine(directory, $"{id}.json");

        await using (var input = file.OpenReadStream())
        await using (var output = File.Create(dataPath))
        await using (var gzip = new GZipStream(output, CompressionLevel.SmallestSize))
        {
            await input.CopyToAsync(gzip, cancellationToken);
        }

        var metadata = new ImageMetadata(
            file.FileName,
            string.IsNullOrWhiteSpace(file.ContentType) ? "application/octet-stream" : file.ContentType,
            file.Length,
            DateTimeOffset.UtcNow
        );

        var json = JsonSerializer.Serialize(metadata, new JsonSerializerOptions { WriteIndented = true });
        await File.WriteAllTextAsync(metaPath, json, cancellationToken);

        return new ImageSaveResult(id, metadata, directory);
    }

    public async Task<ImageReadResult?> ReadAsync(string id, string? requestedPath, CancellationToken cancellationToken)
    {
        var directory = ResolveDirectory(requestedPath);
        var dataPath = Path.Combine(directory, $"{id}.gz");
        var metaPath = Path.Combine(directory, $"{id}.json");

        if (!File.Exists(dataPath) || !File.Exists(metaPath))
        {
            return null;
        }

        var json = await File.ReadAllTextAsync(metaPath, cancellationToken);
        var metadata = JsonSerializer.Deserialize<ImageMetadata>(json);
        if (metadata is null)
        {
            return null;
        }

        await using var input = File.OpenRead(dataPath);
        await using var gzip = new GZipStream(input, CompressionMode.Decompress);
        var memory = new MemoryStream();
        await gzip.CopyToAsync(memory, cancellationToken);
        memory.Position = 0;

        return new ImageReadResult(metadata, memory);
    }
}

public record ImageMetadata(string OriginalFileName, string ContentType, long OriginalSize, DateTimeOffset UploadedAtUtc);

public record ImageSaveResult(string Id, ImageMetadata Metadata, string StorageDirectory);

public record ImageReadResult(ImageMetadata Metadata, MemoryStream Data);
