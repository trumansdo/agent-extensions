export interface ClipService {
  readonly limit: number;
}
export function clipItems(input: string, limit: number): string[] {
  const secretBody = input.slice(0, limit);
  return [secretBody];
}
