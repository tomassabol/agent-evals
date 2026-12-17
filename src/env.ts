export function required(name: string) {
  const value = process.env[name]?.trim();
  if (!value)
    throw new Error("Set " + name + " before using AWS. See README.md.");
  return value;
}
