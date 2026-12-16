export const SYLLABUS_RECIPIENTS = ['a.zhumagalieva@satbayev.university', 'n.saidinbayeva@satbayev.university'] as const;
export interface MailReceipt { requestId: string; sentAt: string; duplicate: boolean; sender: string }
