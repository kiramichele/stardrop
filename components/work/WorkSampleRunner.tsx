"use client";

import { PythonRunner } from "@/components/python/PythonRunner";
import type { CodeFile } from "@/lib/code-files";

/** Run a turned-in Python program on the public work page. */
export function WorkSampleRunner({
  code,
  files,
}: {
  code: string;
  files: CodeFile[];
}) {
  return <PythonRunner getCode={() => code} getFiles={async () => files} />;
}
