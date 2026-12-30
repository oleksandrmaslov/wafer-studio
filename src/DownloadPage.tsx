// Modified by Oleksandr Maslov for Wafer Studio, 2026.
// Based on ZMK Studio, licensed under Apache-2.0.
// SPDX-License-Identifier: Apache-2.0

import { useEffect, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faApple,
  faLinux,
  faWindows,
  IconDefinition,
} from "@fortawesome/free-brands-svg-icons";
import { Download as DownloadIcon, Github, Globe } from "lucide-react";
import releaseData from "./data/release-data.json";
import { Scrollbars } from "./studio/view/Scrollbars";
import { Split } from "./studio/light/Split";
import { Way } from "./studio/view/Hello";
import { Logo } from "./studio/view/Mark";
import "./studio/view/kit.css";
import "./studio/view/view.css";
import "./studio/view/hello.css";

/**
 * The download page for the desktop application.
 *
 * The desktop build exists for one concrete reason, and the page leads with it:
 * browsers expose Web Bluetooth for this on Linux only, so on Windows and macOS
 * a wireless keyboard is unreachable from the web version. Everything else is
 * the same application.
 *
 * It reads `release-data.json`, regenerated before every build from whichever
 * repository `scripts/generate-release-data.js` points at — which is now this
 * project's own, not upstream ZMK Studio's. That file can legitimately be empty
 * (a fork with no published release, or a build made offline), so the empty
 * state is a real layout rather than a page of dead links.
 */

type Platform = "windows" | "mac" | "linux" | "unknown";

const PLATFORMS: Record<
  Exclude<Platform, "unknown">,
  { name: string; icon: IconDefinition }
> = {
  windows: { name: "Windows", icon: faWindows },
  mac: { name: "macOS", icon: faApple },
  linux: { name: "Linux", icon: faLinux },
};

interface DownloadLink {
  name: string;
  /** Matched against the asset filename rather than the whole URL. */
  pattern: RegExp;
}

const PLATFORM_LINKS: Record<Platform, DownloadLink[]> = {
  windows: [
    { name: "Installer (.exe)", pattern: /\.exe$/ },
    { name: "Installer (.msi)", pattern: /\.msi$/ },
  ],
  mac: [{ name: "Disk image (.dmg)", pattern: /\.dmg$/ }],
  linux: [
    { name: "AppImage", pattern: /\.AppImage$/ },
    { name: "Debian package (.deb)", pattern: /\.deb$/ },
    { name: "RPM package (.rpm)", pattern: /\.rpm$/ },
  ],
  unknown: [],
};

interface ReleaseAsset {
  name: string;
  browser_download_url: string;
  size?: number;
}

const release = releaseData as {
  tag_name: string | null;
  html_url?: string;
  assets?: ReleaseAsset[];
};

const assets: ReleaseAsset[] = release.assets ?? [];
const version = release.tag_name;
const releasesUrl =
  release.html_url ??
  "https://github.com/oleksandrmaslov/wafer-studio/releases";
const repoUrl = releasesUrl.replace(/\/releases(\/.*)?$/, "");

function detectPlatform(): Platform {
  if (typeof window === "undefined") return "unknown";

  const agent = window.navigator.userAgent.toLowerCase();
  if (agent.includes("win")) return "windows";
  if (agent.includes("mac")) return "mac";
  if (agent.includes("linux") && !agent.includes("android")) return "linux";

  return "unknown";
}

function findAsset(link: DownloadLink): ReleaseAsset | undefined {
  return assets.find((asset) => link.pattern.test(asset.name));
}

function formatSize(bytes?: number): string | undefined {
  return bytes ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : undefined;
}

export const Download = () => {
  const [platform, setPlatform] = useState<Platform>("unknown");
  useEffect(() => setPlatform(detectPlatform()), []);

  const known = platform === "unknown" ? undefined : PLATFORMS[platform];
  const [first, ...rest] = PLATFORM_LINKS[platform].flatMap((link) => {
    const asset = findAsset(link);
    return asset ? [{ link, asset }] : [];
  });
  const all = (
    Object.keys(PLATFORMS) as Exclude<Platform, "unknown">[]
  ).flatMap((id) => {
    const found = PLATFORM_LINKS[id].flatMap((link) => {
      const asset = findAsset(link);
      return asset ? [{ link, asset }] : [];
    });
    return found.length > 0 ? [{ id, found }] : [];
  });

  return (
    <div className="v-lab">
      <Scrollbars />
      <section className="hello" aria-label="Download">
        <header className="hello-top">
          <Logo />
          <a
            className="button"
            data-kind="ghost"
            data-size="s"
            href={import.meta.env.BASE_URL}
          >
            Open in the browser
          </a>
        </header>
        <Split
          left={
            <div className="hello-say">
              <h1>Wafer Studio for the desktop</h1>
              <p>You need it for Bluetooth on Windows and macOS.</p>
            </div>
          }
          right={
            <div className="hello-ways">
              {known && first ? (
                [first, ...rest].map(({ asset, link }, index) => (
                  <Way
                    key={link.name}
                    isMain={index === 0}
                    icon={<FontAwesomeIcon icon={known.icon} fixedWidth />}
                    title={`Download for ${known.name}`}
                    text={[link.name, formatSize(asset.size)]
                      .filter(Boolean)
                      .join(", ")}
                    href={asset.browser_download_url}
                  />
                ))
              ) : (
                <Way
                  isMain
                  icon={<Globe size={22} aria-hidden="true" />}
                  title="Open in the browser"
                  text={
                    all.length > 0 ? undefined : "There is no desktop build yet"
                  }
                  href={import.meta.env.BASE_URL}
                />
              )}
              <Way
                icon={<Github size={22} aria-hidden="true" />}
                title={version ? `Release ${version}` : "Releases on GitHub"}
                href={releasesUrl}
              />
            </div>
          }
        />
        {all.length > 0 ? (
          <section className="hello-help">
            <h2>All downloads</h2>
            <ol>
              {all.map(({ id, found }) => (
                <li key={id}>
                  <h3>{PLATFORMS[id].name}</h3>
                  <div>
                    {found.map(({ asset, link }) => (
                      <a
                        key={link.name}
                        className="hello-line"
                        href={asset.browser_download_url}
                      >
                        <span>{link.name}</span>
                        <small>{formatSize(asset.size)}</small>
                        <DownloadIcon size={18} aria-hidden="true" />
                      </a>
                    ))}
                  </div>
                </li>
              ))}
            </ol>
          </section>
        ) : (
          <section className="hello-help">
            <h2>Build it yourself</h2>
            <p>This needs Rust, and on Windows the MSVC build tools.</p>
            <pre className="hello-code">
              {`git clone ${repoUrl}\nnpm install\nnpm run tauri build`}
            </pre>
          </section>
        )}
      </section>
    </div>
  );
};
