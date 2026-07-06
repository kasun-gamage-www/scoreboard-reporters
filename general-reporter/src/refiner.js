// Runs the draft-refinement pipeline: a sequence of command-line steps executed
// in the edited/ folder against a saved draft .md file. The steps below are a
// dummy placeholder — swap REFINE_STEPS for the real commands when ready.

import { spawn } from 'node:child_process';
import { access } from 'node:fs/promises';
import path from 'node:path';

const EDITED_DIR = path.resolve('edited');
const STEP_TIMEOUT_MS = 10 * 60 * 1000;

// Dummy refinement: appends a visible marker paragraph so the whole
// Refine -> Refresh loop can be exercised end-to-end.
const DUMMY_REFINE_SCRIPT = [
  "const { readFileSync, writeFileSync } = require('node:fs');",
  'const file = process.argv[1];',
  "const body = readFileSync(file, 'utf8').trimEnd();",
  "writeFileSync(file, `${body}\\n\\n<p><em>Refined by the dummy pipeline at ${new Date().toISOString()}</em></p>\\n`, 'utf8');"
].join('\n');

// Each step runs with cwd = edited/ and `{file}` replaced by the draft file
// name, so real commands can be dropped in as plain CLI invocations, e.g.:
//   { label: 'refine', command: 'my-refiner', args: ['--in-place', '{file}'] }
const REFINE_STEPS = [
  {
    label: 'dummy-refine',
    command: process.execPath,
    args: ['-e', DUMMY_REFINE_SCRIPT, '{file}']
  }
];

export async function refineEditedDraft({ fileName }) {
  const filePath = draftPath(fileName);

  try {
    await access(filePath);
  } catch {
    throw new Error(`Draft not found: ${path.basename(filePath)}. Save a draft first.`);
  }

  const steps = [];

  for (const step of REFINE_STEPS) {
    steps.push(await runStep(step, fileName));
  }

  return { fileName, steps };
}

function draftPath(fileName) {
  const safeFileName = path.basename(String(fileName || ''));

  if (!safeFileName || safeFileName !== fileName || !safeFileName.endsWith('.md')) {
    throw new Error('A valid draft file is required.');
  }

  return path.join(EDITED_DIR, safeFileName);
}

function runStep(step, fileName) {
  const args = step.args.map((arg) => arg.replaceAll('{file}', fileName));

  return new Promise((resolve, reject) => {
    const child = spawn(step.command, args, {
      cwd: EDITED_DIR,
      timeout: STEP_TIMEOUT_MS,
      windowsHide: true
    });
    let stdout = '';
    let stderr = '';

    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.on('error', (error) => {
      reject(new Error(`Refine step "${step.label}" could not start: ${error.message}`));
    });
    child.on('close', (code) => {
      if (code === 0) {
        resolve({
          label: step.label,
          exitCode: 0,
          output: stdout.trim()
        });
        return;
      }

      const detail = stderr.trim() || stdout.trim() || 'no output';
      reject(new Error(`Refine step "${step.label}" failed (exit ${code ?? 'timeout'}): ${detail}`));
    });
  });
}
