/** Operations that one business on this computer has not uploaded yet. */
export interface PendingUpload {
  tenantId: string;
  table: string;
  count: number;
  error: string | null;
}
