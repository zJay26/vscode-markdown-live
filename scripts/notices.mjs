import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export async function writeNotices() {
  const lock = JSON.parse(await readFile('package-lock.json', 'utf8'));
  const sections = ['Markdown Live — third-party notices\n\nIncludes production dependencies; not every module is included in every bundle.\n'];
  for (const [path, entry] of Object.entries(lock.packages)) {
    if (!path || entry.dev) continue;
    let pkg;
    try {
      pkg = JSON.parse(await readFile(join(path, 'package.json'), 'utf8'));
    } catch (error) {
      if (entry.optional && error.code === 'ENOENT') continue;
      throw error;
    }
    const license = typeof pkg.license === 'string' ? pkg.license : JSON.stringify(pkg.license ?? 'See source package');
    sections.push(`${'='.repeat(72)}\n${pkg.name} ${pkg.version}\nLicense: ${license}\n`);
    const files = await readdir(path, { withFileTypes: true });
    for (const file of files) {
      if (!file.isDirectory() && /^(licen[sc]e|copying|notice)(\.|$|-)/i.test(file.name)) {
        sections.push(await readFile(join(path, file.name), 'utf8'));
      }
    }
  }
  await writeFile('dist/THIRD_PARTY_NOTICES.txt', sections.join('\n') + '\n');
}
