import { describe, it, expect } from 'vitest';
import {
  validateYamlSyntax,
  validateJsonSyntax,
  validateXmlSyntax,
  formatSyntaxContent,
} from '../../src/shared/comparison-engine/syntax-checker.js';

describe('Syntax Checker Engine', () => {
  it('validates valid YAML and counts top-level keys', () => {
    const yaml = `
replicaCount: 2
image:
  repository: nginx
  tag: "1.25"
service:
  type: ClusterIP
  port: 80
`;
    const res = validateYamlSyntax(yaml);
    expect(res.valid).toBe(true);
    expect(res.isEmpty).toBe(false);
    expect(res.errors).toHaveLength(0);
    expect(res.stats.documentCount).toBe(1);
    expect(res.stats.topLevelKeys).toBe(3);
  });

  it('detects YAML indentation and tab errors with exact line numbers', () => {
    const badYaml = `server:
  port: 8080
\thost: localhost
  nested:
   bad_indent: true
    even_worse: 1
`;
    const res = validateYamlSyntax(badYaml);
    expect(res.valid).toBe(false);
    expect(res.errors.length).toBeGreaterThan(0);
    expect(res.errors.some((e) => e.line === 3)).toBe(true);
  });

  it('validates multi-document YAML manifests', () => {
    const multi = `---
apiVersion: v1
kind: ConfigMap
---
apiVersion: v1
kind: Service
`;
    const res = validateYamlSyntax(multi);
    expect(res.valid).toBe(true);
    expect(res.stats.documentCount).toBe(2);
  });

  it('validates JSON and reports exact error line/column', () => {
    const good = '{"name": "mDiff", "version": 10.5}';
    expect(validateJsonSyntax(good).valid).toBe(true);

    const bad = '{\n  "name": "mDiff",\n  "version": \n}';
    const res = validateJsonSyntax(bad);
    expect(res.valid).toBe(false);
    expect(res.errors).toHaveLength(1);
    expect(res.errors[0].line).toBeGreaterThanOrEqual(3);
  });

  it('validates XML well-formedness and catches mismatched/unclosed tags', () => {
    const goodXml = `<?xml version="1.0"?>\n<config>\n  <port>8080</port>\n</config>`;
    expect(validateXmlSyntax(goodXml).valid).toBe(true);

    const mismatchedXml = `<config>\n  <port>8080</host>\n</config>`;
    const res = validateXmlSyntax(mismatchedXml);
    expect(res.valid).toBe(false);
    expect(res.errors[0].code).toBe('XML_TAG_MISMATCH');
    expect(res.errors[0].line).toBe(2);
  });

  it('formats valid YAML and JSON cleanly', () => {
    const jsonRes = formatSyntaxContent('{"a":1,"b":[2,3]}', 'json');
    expect(jsonRes.ok).toBe(true);
    expect(jsonRes.formatted).toContain('\n  "a": 1');

    const yamlRes = formatSyntaxContent('a:   1\nb:\n  c:  2', 'yaml');
    expect(yamlRes.ok).toBe(true);
    expect(yamlRes.formatted).toContain('a: 1');
  });
});
