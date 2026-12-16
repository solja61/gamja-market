import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

function sourceFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    return statSync(path).isDirectory() ? sourceFiles(path) : [path];
  });
}

test("프론트 소스에 Supabase 비밀 키나 공개 환경변수 의존성을 넣지 않는다", () => {
  const source = sourceFiles(join(process.cwd(), "src"))
    .filter((path) => /\.(ts|tsx|js|jsx)$/.test(path))
    .map((path) => readFileSync(path, "utf8"))
    .join("\n");
  expect(source).not.toMatch(/SUPABASE_SECRET/i);
  expect(source).not.toMatch(/service_role/i);
  expect(source).not.toMatch(/NEXT_PUBLIC_SUPABASE/i);
});
