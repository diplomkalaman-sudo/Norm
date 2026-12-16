import type { Language } from '../syllabus/config';
export interface ControlApi {
  handleFile(input: { files: FileList | null }): Promise<void>;
  clearAll(): void;
  addStudent(): void;
  processDocument(showSummary?: boolean): Promise<void>;
  showReport(): void;
  closeReport(): void;
  confirmNoTitle(): void;
  confirmTitleBoundary(): void;
  printPDF(): void;
  downloadWord(): void;
  activate(language: Language): void;
  destroy(): void;
}
export function mountControl(root: HTMLElement, language: Language): ControlApi;
