import type {
  PreflightCategory,
  PreflightFinding,
  PreflightSeverity,
  TrackedFile,
} from '../models.js';

type Detector = (file: TrackedFile) => PreflightFinding[];

function finding(
  category: PreflightCategory,
  trackedPath: string,
  severity: PreflightSeverity,
  remediation: string,
): PreflightFinding {
  return { category, trackedPath, severity, remediation, redacted: true };
}

function hasHostPort(content: string): boolean {
  const patterns = [
    /^\s*ports\s*:/m,
    /^\s*-\s*['"]?\d{2,5}:\d{2,5}(?:\/tcp|\/udp)?['"]?\s*$/m,
    /^\s*hostPort\s*:\s*\d{2,5}\s*$/m,
    /\b(?:bind|listen)\s*\(?\s*['"]?(?:0\.0\.0\.0|127\.0\.0\.1|localhost|\d{1,3}(?:\.\d{1,3}){3}):\d{2,5}/i,
    /--publish\s+\d{2,5}:\d{2,5}\b/,
    /\s-p\s+\d{2,5}:\d{2,5}\b/,
    /\b(?:PORT|HOST_PORT)\s*[:=]\s*['"]?\d{2,5}\b/,
    /\.listen\(\s*\d{2,5}\s*[,)]/,
  ];
  return patterns.some((pattern) => pattern.test(content));
}

function hasLocalhostDatabaseBinding(content: string): boolean {
  const patterns = [
    /(?:DB_HOST|DATABASE_HOST|MYSQL_HOST|MARIADB_HOST|POSTGRES_HOST)\s*[:=]\s*['"]?(?:localhost|127\.0\.0\.1)\b/i,
    /(?:mysql|mariadb|postgres(?:ql)?|mongodb):\/\/[^@\s]+@(?:localhost|127\.0\.0\.1)\b/i,
    /(?:host|server)\s*[:=]\s*['"](?:localhost|127\.0\.0\.1)['"]/i,
    /(?:database|db)[\s\S]{0,40}(?:localhost|127\.0\.0\.1)/i,
  ];
  return patterns.some((pattern) => pattern.test(content));
}

function hasCredentialLiteral(content: string): boolean {
  const keyValuePattern =
    /\b(?:password|passwd|pwd|secret|api[_-]?key|access[_-]?key|auth[_-]?token)\s*[:=]\s*['"]([^'"\s]{4,})['"]/gi;
  for (const match of content.matchAll(keyValuePattern)) {
    const value = match[1] ?? '';
    const lower = value.toLowerCase();
    if (
      value.startsWith('${') ||
      value.startsWith('$') ||
      value.startsWith('<') ||
      lower.includes('process.env') ||
      lower.includes('os.environ') ||
      lower.includes('getenv') ||
      lower.includes('example') ||
      lower.includes('changeme') ||
      lower.includes('replace') ||
      lower.includes('your_') ||
      lower === 'redacted'
    ) {
      continue;
    }
    return true;
  }
  const otherPatterns = [
    /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
    /\bAKIA[0-9A-Z]{16}\b/,
    /\bghp_[A-Za-z0-9]{20,}\b/,
    /\bgithub_pat_[A-Za-z0-9_]{20,}\b/,
    /\bsk-[A-Za-z0-9]{16,}\b/,
    /\b(?:mysql|mariadb|postgres(?:ql)?|mongodb):\/\/[^:/\s]+:[^@\s]+@/i,
  ];
  return otherPatterns.some((pattern) => pattern.test(content));
}

function hasAbsoluteLocalPath(content: string): boolean {
  const patterns = [
    /(?:^|[\s'"`(])\/(?:home|Users|root|mnt|var\/www)\/[A-Za-z0-9._-]+/m,
    /[A-Za-z]:\\Users\\[A-Za-z0-9._-]+/,
  ];
  return patterns.some((pattern) => pattern.test(content));
}

function hasPrivilegedConfig(content: string): boolean {
  const patterns = [
    /privileged\s*:\s*true/i,
    /--privileged\b/i,
    /allowPrivilegeEscalation\s*:\s*true/i,
    /cap_add\s*:\s*[\s\S]{0,80}SYS_ADMIN/i,
  ];
  return patterns.some((pattern) => pattern.test(content));
}

function hasHostVolumeMount(content: string): boolean {
  const patterns = [
    /^\s*-\s*['"]?(?:\/|\.\.?\/|~)[^:\n]*:[^:\n]+/m,
    /^\s*type\s*:\s*['"]?bind['"]?\s*$/m,
    /^\s*source\s*:\s*['"]?(?:\/|\.\.?\/|~)/m,
    /--volume[=\s]+(?:\/|\.\.?\/)/,
    /\s-v\s+(?:\/|\.\.?\/)/,
    /docker\.sock/,
  ];
  return patterns.some((pattern) => pattern.test(content));
}

function hasHostNetworkBinding(content: string): boolean {
  const patterns = [
    /network_mode\s*:\s*['"]?host['"]?/i,
    /--network(?:=|\s+)host\b/i,
    /^\s*network\s*:\s*['"]?host['"]?\s*$/m,
    /hostNetwork\s*:\s*true/i,
    /host_network\s*:\s*true/i,
  ];
  return patterns.some((pattern) => pattern.test(content));
}

function hasUnsafeSystemExecution(content: string): boolean {
  const patterns = [
    /\b(?:exec|execSync|execFileSync|spawnSync)\s*\(/,
    /\bos\.(?:system|popen)\s*\(/,
    /\bsubprocess\.(?:run|call|check_call|check_output|Popen)\s*\([^)]*shell\s*=\s*True/,
    /\b(?:shell_exec|passthru|proc_open|popen)\s*\(/,
    /\beval\s*\(/,
  ];
  return patterns.some((pattern) => pattern.test(content));
}

const DETECTORS: Detector[] = [
  (file) =>
    hasHostPort(file.content)
      ? [
          finding(
            'host-port',
            file.path,
            'high',
            'Remove the hardcoded host port. Bind only the container port and read the runtime PORT environment variable.',
          ),
        ]
      : [],
  (file) =>
    hasLocalhostDatabaseBinding(file.content)
      ? [
          finding(
            'localhost-database-binding',
            file.path,
            'high',
            'Remove the localhost database binding. Use the platform-injected DB_HOST and DB_PORT variables for the private tenant database network.',
          ),
        ]
      : [],
  (file) => {
    const name = file.path.split('/').pop() ?? file.path;
    const isTrackedEnv = name === '.env' || (name.startsWith('.env.') && name !== '.env.example');
    return isTrackedEnv
      ? [
          finding(
            'tracked-env-file',
            file.path,
            'critical',
            'Untrack the environment file and remove it from Git history if it contained secrets. Keep only a sanitized .env.example or rely on platform-injected variables.',
          ),
        ]
      : [];
  },
  (file) =>
    hasCredentialLiteral(file.content)
      ? [
          finding(
            'hardcoded-credential',
            file.path,
            'critical',
            'Remove hardcoded credentials, rotate any exposed secret, and use platform-provided secret references or environment variables.',
          ),
        ]
      : [],
  (file) =>
    hasAbsoluteLocalPath(file.content)
      ? [
          finding(
            'absolute-local-path',
            file.path,
            'medium',
            'Replace the absolute local filesystem path with a repository-relative path or a platform-injected runtime path.',
          ),
        ]
      : [],
  (file) =>
    hasPrivilegedConfig(file.content)
      ? [
          finding(
            'privileged-config',
            file.path,
            'critical',
            'Remove privileged flags and elevated capabilities. Containers run unprivileged with a read-only root filesystem and dropped capabilities.',
          ),
        ]
      : [],
  (file) =>
    hasHostVolumeMount(file.content)
      ? [
          finding(
            'host-volume-mount',
            file.path,
            'critical',
            'Remove the host volume mount. Persist data inside the isolated workspace volume or tenant database provided by the platform.',
          ),
        ]
      : [],
  (file) =>
    hasHostNetworkBinding(file.content)
      ? [
          finding(
            'host-network-binding',
            file.path,
            'critical',
            'Remove host network mode. Attach the deployment only to its private workspace network.',
          ),
        ]
      : [],
  (file) =>
    hasUnsafeSystemExecution(file.content)
      ? [
          finding(
            'unsafe-system-execution',
            file.path,
            'high',
            'Remove the unsafe system execution call. Use a safe library API and provide a documented build/runtime command instead.',
          ),
        ]
      : [],
];

export function runDetectors(file: TrackedFile): PreflightFinding[] {
  return DETECTORS.flatMap((detector) => detector(file));
}

export const PROHIBITED_PATTERN_DETECTORS = DETECTORS.length;
