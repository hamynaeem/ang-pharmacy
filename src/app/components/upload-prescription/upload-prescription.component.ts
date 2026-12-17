import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { SessionService } from '../../services/session.service';
import { PrescriptionService } from '../../services/prescription.service';

@Component({
  selector: 'app-upload-prescription',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './upload-prescription.component.html',
  styleUrl: './upload-prescription.component.css'
})
export class UploadPrescriptionComponent {
  busy = false;
  message = '';
  error = '';

  constructor(private session: SessionService, private pres: PrescriptionService) {}

  async onFile(e: Event): Promise<void> {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    const user = this.session.currentUser();
    if (!user) {
      this.error = 'Please sign in before uploading a prescription.';
      return;
    }
    this.busy = true;
    this.error = '';
    this.message = '';
    try {
      await this.pres.uploadPrescription(user.id, file);
      this.message = 'Prescription uploaded securely.';
      input.value = '';
    } catch (error) {
      this.error = error instanceof Error ? error.message : 'Prescription upload failed.';
    } finally {
      this.busy = false;
    }
  }
}

