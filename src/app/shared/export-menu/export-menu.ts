import { Component, ElementRef, HostListener, inject, input, output, signal } from '@angular/core';

/**
 * "Export to Excel" button with a small menu: "Export selected (N)" and "Export all (N)".
 * The parent builds and downloads the file; this only asks for it. Read-only, so it is shown
 * to every role.
 */
@Component({
  selector: 'app-export-menu',
  standalone: true,
  templateUrl: './export-menu.html',
  styleUrls: ['./export-menu.scss']
})
export class ExportMenu {
  private readonly host = inject(ElementRef<HTMLElement>);

  /** Checked rows that the current filters show. */
  readonly selectedCount = input(0);
  /** Rows that the current filters show. */
  readonly totalCount = input(0);
  /** True while a file is being built. */
  readonly busy = input(false);

  readonly exportSelected = output<void>();
  readonly exportAll = output<void>();

  readonly open = signal(false);

  toggle(): void {
    this.open.update(open => !open);
  }

  chooseSelected(): void {
    if (this.selectedCount() === 0) return;
    this.open.set(false);
    this.exportSelected.emit();
  }

  chooseAll(): void {
    if (this.totalCount() === 0) return;
    this.open.set(false);
    this.exportAll.emit();
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: Event): void {
    if (this.open() && !this.host.nativeElement.contains(event.target as Node)) this.open.set(false);
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.open.set(false);
  }
}
