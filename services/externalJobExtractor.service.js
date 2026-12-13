import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import { processExternalJobWithAI } from "./externalJobAI.service.js";

const MIN_CONTENT_LENGTH = 50;
const MAX_PAGE_BYTES = 2_000_000;
const MAX_REDIRECTS = 3;
const TIMEOUT_MS = 15000;

// Private and internal addresses the server must never fetch
const blocked = new BlockList();
[
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.168.0.0", 16],
  ["224.0.0.0", 3],
].forEach(([address, prefix]) => blocked.addSubnet(address, prefix, "ipv4"));

blocked.addAddress("::", "ipv6");
blocked.addAddress("::1", "ipv6");
blocked.addSubnet("fc00::", 7, "ipv6");
blocked.addSubnet("fe80::", 10, "ipv6");

async function assertPublicUrl(url) {
  if (!["http:", "https:"].includes(url.protocol)) {
    throw new Error("The source URL must start with http or https");
  }

  const host = url.hostname.replace(/^\[|\]$/g, "");
  const addresses = isIP(host)
    ? [{ address: host, family: isIP(host) }]
    : await lookup(host, { all: true });

  for (const { address, family } of addresses) {
    if (blocked.check(address, family === 6 ? "ipv6" : "ipv4")) {
      throw new Error("The source URL points to a private address");
    }
  }
}

async function readLimited(response) {
  const chunks = [];
  let size = 0;

  for await (const chunk of response.body) {
    chunks.push(chunk);
    size += chunk.length;
    if (size >= MAX_PAGE_BYTES) break;
  }

  return Buffer.concat(chunks).toString("utf8");
}

async function fetchPage(sourceUrl) {
  let url = new URL(sourceUrl);
  const signal = AbortSignal.timeout(TIMEOUT_MS);

  for (let i = 0; i <= MAX_REDIRECTS; i++) {
    await assertPublicUrl(url);

    const response = await fetch(url, {
      redirect: "manual",
      signal,
      headers: {
        "User-Agent": "JobNixBot/1.0",
        Accept: "text/html,text/plain",
      },
    });

    const location = response.headers.get("location");

    if (response.status >= 300 && response.status < 400 && location) {
      url = new URL(location, url);
      continue;
    }

    if (!response.ok) {
      throw new Error(`Could not load the source page (HTTP ${response.status})`);
    }

    const type = response.headers.get("content-type") || "";

    if (!/text\/|html/i.test(type)) {
      throw new Error("The source URL is not a web page");
    }

    return { html: await readLimited(response), baseUrl: url.href };
  }

  throw new Error("The source page redirected too many times");
}

function decodeEntities(text) {
  return text
    .replace(/&nbsp;/gi, " ")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;|&apos;/gi, "'")
    .replace(/&amp;/gi, "&");
}

// Turn HTML into readable text while keeping link addresses
export function htmlToText(html, baseUrl) {
  const text = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|nav|footer)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(
      /<a\b[^>]*?\shref\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi,
      (_, href, label) => {
        try {
          const link = new URL(decodeEntities(href), baseUrl);

          return ["http:", "https:"].includes(link.protocol)
            ? ` ${label} (${link.href}) `
            : ` ${label} (${decodeEntities(href)}) `;
        } catch {
          return ` ${label} `;
        }
      }
    )
    .replace(/<li\b[^>]*>/gi, "\n- ")
    .replace(/<\/?(p|div|br|h[1-6]|ul|ol|tr|section|article)\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ");

  return decodeEntities(text)
    .replace(/[ \t]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .trim();
}

// Use stored page content first, then the live page, then existing fields
async function getJobContent(job) {
  const stored = typeof job.raw_content === "string" ? job.raw_content.trim() : "";

  if (stored.length >= MIN_CONTENT_LENGTH) {
    return /<[a-z][\s\S]*>/i.test(stored)
      ? htmlToText(stored, job.source_url || undefined)
      : stored;
  }

  let fetchError = null;

  if (job.source_url) {
    try {
      const { html, baseUrl } = await fetchPage(job.source_url);
      const text = htmlToText(html, baseUrl);

      if (text.length >= MIN_CONTENT_LENGTH) return text;
    } catch (error) {
      fetchError = error;
    }
  }

  const fallback = [
    ["Title", job.title],
    ["Company", job.company],
    ["Location", job.location],
    ["Employment type", job.employment_type],
    ["Salary", job.salary],
    ["Description", job.description],
    ["Requirements", job.requirements],
    ["Application link", job.application_url],
  ]
    .filter(([, value]) => value)
    .map(([label, value]) => `${label}: ${value}`)
    .join("\n");

  if (job.description && fallback.length >= MIN_CONTENT_LENGTH) return fallback;

  throw fetchError || new Error("This job has no content for AI to process");
}

export async function extractExternalJob(job) {
  const content = await getJobContent(job);

  return processExternalJobWithAI(content);
}