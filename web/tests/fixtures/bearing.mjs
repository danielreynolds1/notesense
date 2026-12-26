import { readFileSync, writeFileSync } from "node:fs";

export function bearingWithSetup() {
  const source = readFileSync(new URL("./bearing-vibration.html", import.meta.url), "utf8");
  const sensor = readFileSync(new URL("./sensor-mount.png", import.meta.url)).toString("base64");
  return (
    source +
    '<img src="data:image/png;base64,' +
    sensor +
    '" alt="Sensor A on the bearing housing" />'
  );
}
if (import.meta.main)
  writeFileSync(process.argv[2], bearingWithSetup(), { flag: "wx", mode: 0o600 });
