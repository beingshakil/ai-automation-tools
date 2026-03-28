/**
 * File uploader component
 */

export class FileUploader {
  private uploadAreaEl: HTMLElement;
  private fileInfoCardEl: HTMLElement;
  private fileNameEl: HTMLElement;
  private keywordCountEl: HTMLElement;

  constructor() {
    this.uploadAreaEl = document.getElementById('uploadArea')!;
    this.fileInfoCardEl = document.getElementById('fileInfoCard')!;
    this.fileNameEl = document.getElementById('fileName')!;
    this.keywordCountEl = document.getElementById('keywordCount')!;
  }

  showFileInfo(filename: string, keywordCount: number): void {
    // Hide upload area, show file info card
    this.uploadAreaEl.classList.add('hidden');
    this.fileInfoCardEl.classList.remove('hidden');

    // Update file details
    this.fileNameEl.textContent = this.getDisplayName(filename).toUpperCase();
    this.keywordCountEl.textContent = `${keywordCount} ROWS UPLOADED`;
  }

  reset(): void {
    // Show upload area, hide file info card
    this.uploadAreaEl.classList.remove('hidden');
    this.fileInfoCardEl.classList.add('hidden');

    // Reset file name display
    this.fileNameEl.textContent = 'filename.xlsx';
    this.keywordCountEl.textContent = '0 rows uploaded';
  }

  getDisplayName(filename: string, maxLength: number = 30): string {
    if (filename.length <= maxLength) return filename;
    const ext = filename.split('.').pop() || '';
    const name = filename.slice(0, maxLength - ext.length - 4);
    return `${name}...${ext}`;
  }
}
