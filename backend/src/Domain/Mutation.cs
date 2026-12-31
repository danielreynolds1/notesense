using System.Buffers;

namespace NoteSense.Domain;

public sealed record Mutation(string Kind, string Actor, string Epoch, string Key, string Fingerprint)
{
    // Object property order is insignificant. Array order, exact source bytes
    // (by digest), the target and preconditions are part of the operation.
    public static string FingerprintOf(Node value)
    {
        var buffer = new ArrayBufferWriter<byte>();
        using var json = new Utf8JsonWriter(buffer);
        void Write(Node? node)
        {
            switch (node)
            {
                case null: json.WriteNullValue(); break;
                case Obj obj:
                    json.WriteStartObject();
                    foreach (var pair in obj.OrderBy(x => x.Key, StringComparer.Ordinal))
                    {
                        json.WritePropertyName(pair.Key);
                        Write(pair.Value);
                    }
                    json.WriteEndObject();
                    break;
                case Arr array:
                    json.WriteStartArray();
                    foreach (var entry in array) Write(entry);
                    json.WriteEndArray();
                    break;
                default:
                    if (node.GetValueKind() == JsonValueKind.Number) json.WriteNumberValue(node.Number());
                    else node.WriteTo(json);
                    break;
            }
        }
        Write(value);
        json.Flush();
        return Hash(buffer.WrittenSpan);
    }
}

public sealed record Outcome(Obj Result, int Status = 200);
