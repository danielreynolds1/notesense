# Native report conversion

Prepare one UTF-8 HTML or Markdown document per page. Embed every diagram as a static `data:image/png;base64,...` or `data:image/jpeg;base64,...` URL. Use the exact MIME type, standard padded Base64 without spaces or line wraps, and a single image per URL. Original bytes are retained for recovery. The viewer receives only a fixed layout and normalised PNGs.

## Supported content

- Use headings, paragraphs, hard breaks, lists, blockquotes, text emphasis, inline and fenced code, simple rectangular tables and images. Supply explicit widths and heights for diagrams if the intrinsic size is unsuitable. Use unmerged cells. Empty cells keep their area.
- HTML accepts literal pixel, point and percentage widths, heights, padding, borders, colours, text alignment and basic typography. Stylesheets, scripts and handlers cannot execute. Link labels are printable. Discarded navigation, harmless styling substitutions, unavailable targets and duplicate keys produce warnings. Generated warnings contain no raw file content.
- Markdown uses CommonMark with pipe tables. Raw HTML and code are printed literally. Put `{#key}` on a line immediately above a supported block. A blank line detaches the marker. Escaped markers and markers inside code remain text.
- HTML uses `data-id` on a supported block, cell, row or image. Keys are case-sensitive. Reusing a key makes it ambiguous and removes the target. Preserve both the name and the intended region across corrections. Existing marks can then follow the same fractional position. Missing targets use the editor's existing fallback.
- Logical text preserves hard breaks, cell and paragraph boundaries while joining formatting runs. Soft wrapping never splits a search fragment. Source markup, URLs, alt text, chart pixels and handwriting do not become searchable content.

The converter rejects empty or invalid UTF-8, NUL, unsupported visible content such as interactive forms, canvas or SVG charts, external or malformed images, multi-frame data, impossible tables, missing glyphs and disagreement between printed and searchable content. Browser-only imports retain their own preview and warning rules.

| Limit | Maximum |
| --- | ---: |
| Source including data URLs | 16 MiB |
| Nodes and nesting | 50,000 nodes and 64 levels |
| Table columns | 256 |
| Image dimensions and pixels | 16,384 on either side, 16 million pixels per image and 32 million in total |
| Normalised image | 65 MiB |
| Drawings, glyphs and outline commands | 400,000, 200,000 and 500,000 respectively |
| Layout content width and total height | 16,384 and 5,000,000 units |
| Entire internal response | 96 MiB |
| Processing deadline | 30 seconds |

The API sends only the format and bounded bytes to `POST /convert/html` or `POST /convert/markdown` on the internal HTTPS origin in `NOTESENSE_CONVERTER_URL`. Mount its CA at `NOTESENSE_CONVERTER_CA` and the same random secret of at least 32 characters as `NOTESENSE_CONVERTER_SECRET` in both deployments. Do not expose this route through ingress. The converter accepts one active request by default. It launches a clean .NET child with no inherited credentials, sends bytes over stdin, checks the output limit and terminates the process on timeout or cancellation. The API validates the resulting document before opening a publication transaction.

## Reference check

From the repository root, run the following commands with Docker, Node 26 and a temporary output directory. These exercises need no tenant or database.

```sh
docker build --target verify -f backend/Dockerfile .
docker build --target converter -f backend/Dockerfile -t notesense-converter:local .
work=$(mktemp -d)
node web/tests/fixtures/bearing.mjs "$work/bearing.html"
docker run --rm -i --network none --read-only --cap-drop ALL notesense-converter:local worker html < "$work/bearing.html" > "$work/initial.json"
docker run --rm -i --network none --read-only --cap-drop ALL notesense-converter:local worker markdown < web/tests/fixtures/bearing-vibration.md > "$work/correction.json"
```

Both outputs must contain regions `vibration-trace` and `bearing-rms`. The graph peaks at 60 seconds on a 100 second trace, then 120 seconds on a 200 second trace. The HTML case includes the sensor image. The correction has one JPEG graph. The automated tests check every drawing and anchor within 0.0001 layout units, exact printable text and breaks, exact decoded PNG pixels and JPEG channel differences of at most four levels with mean below 0.5.

## Dependency review

The locked converter uses [AngleSharp 1.11.4](https://www.nuget.org/packages/AngleSharp/1.11.4) under MIT, [Markdig 1.8.0](https://www.nuget.org/packages/Markdig/1.8.0) under BSD-2-Clause, and [Meziantou.Framework.Fonts 1.0.19](https://www.nuget.org/packages/Meziantou.Framework.Fonts/1.0.19) and [Meziantou.Framework.Imaging 1.2.31](https://www.nuget.org/packages/Meziantou.Framework.Imaging/1.2.31) under MIT. All four are managed libraries. The package metadata and licence files were checked before pinning. Their [notices](src/Converter.Cli/Notices/) and the [SIL Open Font Licences](src/Converter.Cli/Fonts/) accompany the published converter. Only the five exact Latin WOFF faces from the editor's pinned Noto Sans and Noto Sans Mono packages are loaded, from embedded resources. The selected libraries need no licence server, host font directory, native graphics toolkit, script interpreter or browser. Review package and notice changes together and rerun the Linux fixture comparison before upgrading.
