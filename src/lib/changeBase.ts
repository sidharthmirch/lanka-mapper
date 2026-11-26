/** Years change can be measured from at `year`: every earlier data year. */
export function changeBaseOptions(years: readonly number[], year: number): number[] {
  return [...years].filter((y) => y < year).sort((a, b) => b - a)
}
