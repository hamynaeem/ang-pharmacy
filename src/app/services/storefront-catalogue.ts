export function isStorefrontMedicineSellable(medicine: Record<string, unknown> | null | undefined): boolean {
  return medicine !== null && medicine !== undefined && medicine['active'] !== false;
}
