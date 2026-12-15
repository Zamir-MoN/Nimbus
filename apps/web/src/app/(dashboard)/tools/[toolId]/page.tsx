'use client';

import React, { useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Play, Copy, Check, AlertCircle, Loader2, ShieldAlert } from 'lucide-react';
import { DEFAULT_TOOL_DEFINITIONS, type ToolExecutionDTO } from '@nimbus/shared';
import { apiFetch, ApiError, formatBytes } from '@/lib/api';
import { usePageEntrance } from '@/lib/gsap';
import { ToolIconBadge } from '@/components/tools/ToolIcon';

async function shaHex(algorithm: 'SHA-256' | 'SHA-384' | 'SHA-512', data: ArrayBuffer) {
  const hashBuffer = await crypto.subtle.digest(algorithm, data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function evaluatePasswordStrength(pw: string) {
  let charset = 0;
  if (/[a-z]/.test(pw)) charset += 26;
  if (/[A-Z]/.test(pw)) charset += 26;
  if (/[0-9]/.test(pw)) charset += 10;
  if (/[^a-zA-Z0-9]/.test(pw)) charset += 32;

  const entropyBits = pw.length && charset ? Math.round(pw.length * Math.log2(charset) * 10) / 10 : 0;
  const rating =
    entropyBits >= 80
      ? 'Very Strong'
      : entropyBits >= 60
        ? 'Strong'
        : entropyBits >= 40
          ? 'Moderate'
          : 'Weak';

  const feedback: string[] = [];
  if (pw.length < 12) feedback.push('Use at least 12 characters');
  if (!/[A-Z]/.test(pw)) feedback.push('Add uppercase letters');
  if (!/[0-9]/.test(pw)) feedback.push('Add numbers');
  if (!/[^a-zA-Z0-9]/.test(pw)) feedback.push('Add special symbols');

  return { length: pw.length, charsetSize: charset, entropyBits, rating, feedback };
}

function convertTextCase(text: string, mode: string): string {
  const words = text
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  switch (mode) {
    case 'upper':
      return text.toUpperCase();
    case 'lower':
      return text.toLowerCase();
    case 'camel':
      return words
        .map((w, i) => (i === 0 ? w.toLowerCase() : w[0].toUpperCase() + w.slice(1).toLowerCase()))
        .join('');
    case 'snake':
      return words.map((w) => w.toLowerCase()).join('_');
    case 'kebab':
      return words.map((w) => w.toLowerCase()).join('-');
    case 'sort-lines':
      return text.split(/\r?\n/).sort().join('\n');
    case 'dedupe-lines':
      return Array.from(new Set(text.split(/\r?\n/))).join('\n');
    default:
      return text;
  }
}

function convertDataFormat(text: string, direction: string): unknown {
  if (direction === 'json-to-env') {
    const obj = JSON.parse(text) as Record<string, unknown>;
    return Object.entries(obj)
      .map(([k, v]) => `${k}=${typeof v === 'string' ? v : JSON.stringify(v)}`)
      .join('\n');
  }
  if (direction === 'env-to-json') {
    const out: Record<string, string> = {};
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const idx = trimmed.indexOf('=');
      if (idx > 0) {
        out[trimmed.slice(0, idx).trim()] = trimmed.slice(idx + 1).trim();
      }
    }
    return out;
  }
  if (direction === 'json-to-csv') {
    const arr = JSON.parse(text) as Array<Record<string, unknown>>;
    if (!Array.isArray(arr) || arr.length === 0) return '';
    const keys = Object.keys(arr[0]);
    const rows = [
      keys.join(','),
      ...arr.map((row) => keys.map((k) => JSON.stringify(row[k] ?? '')).join(',')),
    ];
    return rows.join('\n');
  }
  return text;
}

export default function ToolDetailPage() {
  const params = useParams<{ toolId: string }>();
  const toolId = params.toolId;
  const queryClient = useQueryClient();
  const pageRef = useRef<HTMLDivElement>(null);

  usePageEntrance(pageRef, [toolId]);

  const tool = useMemo(
    () => DEFAULT_TOOL_DEFINITIONS.find((t) => t.id === toolId) ?? null,
    [toolId],
  );

  // Generic form state
  const [target, setTarget] = useState('');
  const [secondary, setSecondary] = useState('');
  const [mode, setMode] = useState('format');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [output, setOutput] = useState<unknown>(null);
  const [copied, setCopied] = useState(false);

  const historyQuery = useQuery({
    queryKey: ['tools', 'history', toolId],
    queryFn: () =>
      apiFetch<{ executions: ToolExecutionDTO[] }>(`/api/tools/history?toolId=${toolId}&limit=8`),
    enabled: Boolean(tool && tool.runsOn !== 'client'),
  });

  if (!tool) {
    return (
      <div className="nimbus-card p-8 text-center space-y-3">
        <p className="text-sm font-medium text-text-primary">Tool not found</p>
        <Link href="/tools" className="text-xs text-accent-primary hover:underline">
          Back to Tools
        </Link>
      </div>
    );
  }

  async function handleRun(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setRunning(true);

    try {
      // Client-only tools
      if (toolId === 'password-strength') {
        setOutput(evaluatePasswordStrength(target));
        return;
      }

      if (toolId === 'text-converter') {
        setOutput({ result: convertTextCase(target, mode === 'format' ? 'camel' : mode) });
        return;
      }

      if (toolId === 'file-format') {
        const result = convertDataFormat(target, mode === 'format' ? 'json-to-env' : mode);
        setOutput({ result });
        return;
      }

      if (toolId === 'file-metadata') {
        if (!selectedFile) throw new Error('Please choose a local file first');
        const headerBytes = new Uint8Array(await selectedFile.slice(0, 16).arrayBuffer());
        const magicHex = Array.from(headerBytes)
          .map((b) => b.toString(16).padStart(2, '0'))
          .join(' ');
        setOutput({
          name: selectedFile.name,
          sizeBytes: selectedFile.size,
          sizeFormatted: formatBytes(selectedFile.size),
          mimeType: selectedFile.type || 'application/octet-stream',
          lastModified: new Date(selectedFile.lastModified).toISOString(),
          magicBytesHex: magicHex,
        });
        return;
      }

      if (toolId === 'file-hash' || toolId === 'file-hash-verify') {
        let buffer: ArrayBuffer;
        if (selectedFile) {
          buffer = await selectedFile.arrayBuffer();
        } else {
          buffer = new TextEncoder().encode(target).buffer;
        }
        const [sha256, sha384, sha512] = await Promise.all([
          shaHex('SHA-256', buffer),
          shaHex('SHA-384', buffer),
          shaHex('SHA-512', buffer),
        ]);
        const expected = secondary.trim().toLowerCase();
        setOutput({
          source: selectedFile ? selectedFile.name : 'text-input',
          sha256,
          sha384,
          sha512,
          ...(toolId === 'file-hash-verify' && expected
            ? {
                expected,
                matches: [sha256, sha384, sha512].includes(expected),
              }
            : {}),
        });
        return;
      }

      // Server-executed tools
      const inputMap: Record<string, Record<string, unknown>> = {
        'dns-lookup': { domain: target, type: mode === 'format' ? 'ALL' : mode },
        ping: { host: target, port: Number(secondary) || 443, count: 4 },
        traceroute: { host: target },
        'public-ip': {},
        'http-headers': { url: target },
        'ssl-check': { host: target, port: Number(secondary) || 443 },
        'uptime-check': { url: target },
        'security-headers': { url: target },
        'ssl-config': { host: target, port: Number(secondary) || 443 },
        'site-diagnostics': { url: target },
        'rdap-domain': { domain: target },
        'ip-intel': { ip: target },
        'ct-subdomains': { domain: target },
        'email-osint': { target },
        'username-osint': { username: target },
        'robots-inspector': { url: target },
        'wayback-lookup': { url: target },
        'mac-vendor': { mac: target },
        'phone-osint': { phone: target },
        'crypto-osint': { address: target },
        'threat-hash': { hash: target },
        'url-unshorten': { url: target },
        'geo-osint': { coords: target },
        'dork-builder': { target },
        'osint-library': { query: target },
        'json-formatter': { text: target, mode: mode === 'minify' ? 'minify' : 'format', indent: 2 },
        base64: { text: target, action: mode === 'decode' ? 'decode' : 'encode' },
        'url-codec': { text: target, action: mode === 'decode' ? 'decode' : 'encode' },
        'hash-generator': { text: target },
        'jwt-inspector': { token: target },
        'uuid-generator': { count: Number(target) || 5 },
        'timestamp-converter': { value: target },
        'regex-tester': { pattern: secondary, flags: mode === 'format' ? 'g' : mode, text: target },
      };

      const res = await apiFetch<{ execution: ToolExecutionDTO }>('/api/tools/execute', {
        method: 'POST',
        body: JSON.stringify({
          toolId,
          input: inputMap[toolId] ?? { value: target },
        }),
      });

      setOutput(res.execution.output);
      queryClient.invalidateQueries({ queryKey: ['tools', 'history', toolId] });
    } catch (err) {
      setError(err instanceof ApiError || err instanceof Error ? err.message : 'Execution failed');
    } finally {
      setRunning(false);
    }
  }

  function copyOutput() {
    if (output === null) return;
    navigator.clipboard.writeText(
      typeof output === 'string' ? output : JSON.stringify(output, null, 2),
    );
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  const isFileTool = ['file-metadata', 'file-hash', 'file-hash-verify'].includes(toolId);
  const isTextareaTool = [
    'json-formatter',
    'base64',
    'url-codec',
    'hash-generator',
    'jwt-inspector',
    'regex-tester',
    'text-converter',
    'file-format',
  ].includes(toolId);

  return (
    <div ref={pageRef} className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <Link
          href="/tools"
          className="inline-flex items-center gap-1.5 text-xs text-text-secondary hover:text-text-primary"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> All Tools
        </Link>
        <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-bg-card border border-border-subtle text-text-muted">
          {tool.runsOn}
        </span>
      </div>

      {tool.requiresPermissionNote && (
        <div className="rounded-lg border border-status-warning/30 bg-status-warning/10 px-4 py-2.5 text-xs text-status-warning flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          <span>{tool.requiresPermissionNote}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Input Form */}
        <form onSubmit={handleRun} className="lg:col-span-5 nimbus-card p-5 space-y-4">
          <div className="flex items-start gap-3">
            <ToolIconBadge icon={tool.icon} category={tool.category} size="lg" />
            <div>
              <h2 className="text-base font-semibold text-text-primary">{tool.name}</h2>
              <p className="text-xs text-text-secondary mt-1">{tool.description}</p>
            </div>
          </div>

          {isFileTool && (
            <div>
              <label className="block text-xs text-text-secondary mb-1.5">Select Local File</label>
              <input
                type="file"
                onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
                className="nimbus-input w-full px-3 py-2 text-xs file:mr-3 file:rounded file:border-0 file:bg-accent-primary/15 file:px-2.5 file:py-1 file:text-xs file:text-accent-primary"
              />
            </div>
          )}

          {toolId !== 'public-ip' && toolId !== 'file-metadata' && (
            <div>
              <label className="block text-xs text-text-secondary mb-1.5">
                {toolId === 'uuid-generator'
                  ? 'Count (1 - 100)'
                  : toolId === 'timestamp-converter'
                    ? 'Unix Timestamp or ISO Date (leave blank for now)'
                    : toolId === 'password-strength'
                      ? 'Password to evaluate (stays in browser)'
                      : isTextareaTool
                        ? 'Input Payload'
                        : 'Target Host / Domain / URL'}
              </label>

              {isTextareaTool ? (
                <textarea
                  rows={6}
                  value={target}
                  onChange={(e) => setTarget(e.target.value)}
                  placeholder="Enter input..."
                  className="nimbus-input w-full px-3 py-2.5 text-xs font-mono"
                />
              ) : (
                <input
                  type={toolId === 'password-strength' ? 'password' : 'text'}
                  value={target}
                  onChange={(e) => setTarget(e.target.value)}
                  placeholder={
                    toolId === 'uuid-generator'
                      ? '5'
                      : toolId === 'dns-lookup' || toolId === 'rdap-domain' || toolId === 'ct-subdomains'
                        ? 'example.com'
                        : toolId === 'ip-intel'
                          ? '8.8.8.8'
                          : toolId === 'email-osint'
                            ? 'user@example.com or example.com'
                            : toolId === 'username-osint'
                              ? 'torvalds'
                              : toolId === 'mac-vendor'
                                ? '00:1A:2B:3C:4D:5E'
                                : toolId === 'phone-osint'
                                  ? '+919876543210'
                                  : toolId === 'crypto-osint'
                                    ? '0x... or bc1...'
                                    : toolId === 'threat-hash'
                                      ? 'SHA-256 / MD5 hash'
                                      : toolId === 'geo-osint'
                                        ? '28.6139, 77.2090'
                                        : toolId === 'osint-library'
                                          ? 'Keyword (or leave blank for all)'
                                          : 'https://example.com'
                  }
                  className="nimbus-input w-full px-3 py-2.5 text-xs font-mono"
                />
              )}
            </div>
          )}

          {(['ping', 'ssl-check', 'ssl-config'].includes(toolId) ||
            toolId === 'regex-tester' ||
            toolId === 'file-hash-verify') && (
            <div>
              <label className="block text-xs text-text-secondary mb-1.5">
                {toolId === 'regex-tester'
                  ? 'Regex Pattern'
                  : toolId === 'file-hash-verify'
                    ? 'Expected SHA-256 / SHA-512 Digest'
                    : 'Port (default 443)'}
              </label>
              <input
                type="text"
                value={secondary}
                onChange={(e) => setSecondary(e.target.value)}
                placeholder={
                  toolId === 'regex-tester'
                    ? '[a-z]+\\d+'
                    : toolId === 'file-hash-verify'
                      ? 'Paste expected hex digest...'
                      : '443'
                }
                className="nimbus-input w-full px-3 py-2 text-xs font-mono"
              />
            </div>
          )}

          {['dns-lookup', 'json-formatter', 'base64', 'url-codec', 'text-converter', 'file-format', 'regex-tester'].includes(
            toolId,
          ) && (
            <div>
              <label className="block text-xs text-text-secondary mb-1.5">Option / Mode</label>
              <select
                value={mode}
                onChange={(e) => setMode(e.target.value)}
                className="nimbus-input w-full px-3 py-2 text-xs"
              >
                {toolId === 'dns-lookup' && (
                  <>
                    <option value="ALL">ALL Records</option>
                    <option value="A">A</option>
                    <option value="AAAA">AAAA</option>
                    <option value="MX">MX</option>
                    <option value="TXT">TXT</option>
                    <option value="NS">NS</option>
                    <option value="CNAME">CNAME</option>
                  </>
                )}
                {toolId === 'json-formatter' && (
                  <>
                    <option value="format">Pretty Format (2 spaces)</option>
                    <option value="minify">Minify</option>
                  </>
                )}
                {(toolId === 'base64' || toolId === 'url-codec') && (
                  <>
                    <option value="encode">Encode</option>
                    <option value="decode">Decode</option>
                  </>
                )}
                {toolId === 'text-converter' && (
                  <>
                    <option value="camel">camelCase</option>
                    <option value="snake">snake_case</option>
                    <option value="kebab">kebab-case</option>
                    <option value="upper">UPPERCASE</option>
                    <option value="lower">lowercase</option>
                    <option value="sort-lines">Sort Lines</option>
                    <option value="dedupe-lines">Deduplicate Lines</option>
                  </>
                )}
                {toolId === 'file-format' && (
                  <>
                    <option value="json-to-env">JSON → .env</option>
                    <option value="env-to-json">.env → JSON</option>
                    <option value="json-to-csv">JSON Array → CSV</option>
                  </>
                )}
                {toolId === 'regex-tester' && (
                  <>
                    <option value="g">Global (g)</option>
                    <option value="gi">Global + Case-Insensitive (gi)</option>
                    <option value="gm">Global + Multiline (gm)</option>
                  </>
                )}
              </select>
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-status-danger/30 bg-status-danger/10 p-3 text-xs text-status-danger flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={running}
            className="w-full flex items-center justify-center gap-2 rounded-lg bg-accent-primary text-bg-primary font-medium text-xs py-2.5 px-4 hover:opacity-90 disabled:opacity-60 min-h-[42px]"
          >
            {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
            <span>{running ? 'Running...' : 'Run Tool'}</span>
          </button>
        </form>

        {/* Output Panel */}
        <div className="lg:col-span-7 nimbus-card p-5 flex flex-col min-h-[340px]">
          <div className="flex items-center justify-between pb-3 border-b border-border-subtle">
            <span className="text-xs font-semibold text-text-primary">Output</span>
            {output !== null && (
              <button
                onClick={copyOutput}
                className="flex items-center gap-1.5 text-xs text-text-secondary hover:text-text-primary"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-status-success" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
            )}
          </div>

          <div className="flex-1 mt-3 overflow-auto">
            {output === null ? (
              <div className="h-full flex items-center justify-center text-xs text-text-muted">
                Run the tool to inspect output here.
              </div>
            ) : (
              <pre className="text-xs font-mono text-text-primary whitespace-pre-wrap break-words bg-bg-secondary p-4 rounded-lg border border-border-subtle">
                {typeof output === 'string' ? output : JSON.stringify(output, null, 2)}
              </pre>
            )}
          </div>
        </div>
      </div>

      {/* Recent Tool Execution History */}
      {tool.runsOn !== 'client' && (historyQuery.data?.executions.length ?? 0) > 0 && (
        <div className="nimbus-card p-5">
          <h3 className="text-xs font-semibold text-text-primary mb-3">Recent Executions</h3>
          <div className="divide-y divide-border-subtle">
            {historyQuery.data!.executions.map((ex) => (
              <div key={ex.id} className="py-2 flex items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      ex.status === 'success' ? 'bg-status-success' : 'bg-status-danger'
                    }`}
                  />
                  <span className="font-mono text-text-secondary truncate">{ex.inputSummary}</span>
                </div>
                <div className="flex items-center gap-3 text-[11px] font-mono text-text-muted shrink-0">
                  <span>{ex.durationMs}ms</span>
                  <span>{new Date(ex.createdAt).toLocaleTimeString()}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
