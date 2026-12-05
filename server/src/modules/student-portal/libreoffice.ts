import { existsSync } from 'node:fs';
import { delimiter, isAbsolute, join } from 'node:path';
import { env } from '../../config/env.js';

function findOnPath(command: string) {
  const extensions = process.platform === 'win32'
    ? (process.env.PATHEXT ?? '.EXE;.COM').split(';').filter(Boolean)
    : [''];
  const names = extensions.some((extension) => command.toLowerCase().endsWith(extension.toLowerCase()))
    ? [command]
    : extensions.map((extension) => `${command}${extension}`);
  for (const directory of (process.env.PATH ?? '').split(delimiter)) {
    for (const name of names) {
      const candidate = join(directory, name);
      if (existsSync(candidate)) return candidate;
    }
  }
  return null;
}

export function resolveLibreOfficeCommand(): string | null {
  const configured = env.LIBREOFFICE_PATH.trim();
  if (configured && (isAbsolute(configured) || configured.includes('/') || configured.includes('\\'))) {
    return existsSync(configured) ? configured : null;
  }
  if (configured) {
    const configuredCommand = findOnPath(configured);
    if (configuredCommand) return configuredCommand;
  }

  if (process.platform === 'win32') {
    const windowsCandidates = [
      process.env.ProgramFiles && join(process.env.ProgramFiles, 'LibreOffice', 'program', 'soffice.exe'),
      process.env['ProgramFiles(x86)'] && join(process.env['ProgramFiles(x86)']!, 'LibreOffice', 'program', 'soffice.exe'),
      process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Programs', 'LibreOffice', 'program', 'soffice.exe'),
    ].filter((candidate): candidate is string => Boolean(candidate));
    const found = windowsCandidates.find((candidate) => existsSync(candidate));
    if (found) return found;
  } else if (process.platform === 'darwin') {
    const macCandidates = [
      '/Applications/LibreOffice.app/Contents/MacOS/soffice',
      '/Applications/LibreOffice.app/Contents/MacOS/libreoffice',
    ];
    const found = macCandidates.find((candidate) => existsSync(candidate));
    if (found) return found;
  } else {
    const linuxCandidates = ['/usr/bin/soffice', '/usr/local/bin/soffice', '/usr/bin/libreoffice', '/usr/local/bin/libreoffice'];
    const found = linuxCandidates.find((candidate) => existsSync(candidate));
    if (found) return found;
  }

  return findOnPath('soffice') ?? findOnPath('libreoffice');
}
