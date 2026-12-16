import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { linuxPackageKind, packageAssetName, parseLinuxUpdateYml, selectPackageAsset, sha512Base64 } from "../app/main/services/updatePackage";

const YML = `version: 2.46.0
files:
  - url: KKSS-2.46.0-linux-x64.AppImage
    sha512: abcDEF123+/==
    size: 111
  - url: KKSS-2.46.0-linux-x64.deb
    sha512: xyz789+/==
    size: 222
path: KKSS-2.46.0-linux-x64.AppImage
sha512: abcDEF123+/==
releaseDate: '2026-12-01T00:00:00.000Z'
`;

describe("package asset selection", () => {
  it("names assets with electron-builder's template", () => {
    expect(packageAssetName("KKSS", "2.46.0", "x64", "deb")).toBe("KKSS-2.46.0-linux-x64.deb");
    expect(packageAssetName("KKSS", "2.46.0", "arm64", "rpm")).toBe("KKSS-2.46.0-linux-arm64.rpm");
  });
  it("selects the matching asset and none otherwise", () => {
    const assets = [
      { name: "KKSS-2.46.0-linux-x64.AppImage", browser_download_url: "https://x/appimage" },
      { name: "KKSS-2.46.0-linux-x64.deb", browser_download_url: "https://x/deb" },
      { name: "KKSS-2.46.0-linux-arm64.deb", browser_download_url: "https://x/deb-arm" },
    ];
    expect(selectPackageAsset(assets, "KKSS", "2.46.0", "x64", "deb")?.browser_download_url).toBe("https://x/deb");
    expect(selectPackageAsset(assets, "KKSS", "2.46.0", "x64", "rpm")).toBeUndefined();
    expect(selectPackageAsset(undefined, "KKSS", "2.46.0", "x64", "deb")).toBeUndefined();
  });
  it("prefers deb when dpkg exists, rpm otherwise", () => {
    expect(linuxPackageKind(true, true)).toBe("deb");
    expect(linuxPackageKind(true, false)).toBe("deb");
    expect(linuxPackageKind(false, true)).toBe("rpm");
    expect(linuxPackageKind(false, false)).toBeUndefined();
  });
});

describe("latest-linux.yml parsing", () => {
  it("reads each file's sha512 and size, ignoring the header scalars", () => {
    const files = parseLinuxUpdateYml(YML);
    expect(files.get("KKSS-2.46.0-linux-x64.deb")).toEqual({ sha512: "xyz789+/==", size: 222 });
    expect(files.get("KKSS-2.46.0-linux-x64.AppImage")?.sha512).toBe("abcDEF123+/==");
    expect(files.size).toBe(2);
  });
  it("drops entries whose checksum never appears", () => {
    const files = parseLinuxUpdateYml("files:\n  - url: a.deb\n    size: 3\n");
    expect(files.size).toBe(0);
  });
  it("hashes bytes to the recorded base64 form", () => {
    const bytes = new TextEncoder().encode("package-bytes");
    expect(sha512Base64(bytes)).toBe(createHash("sha512").update(bytes).digest("base64"));
  });
});
