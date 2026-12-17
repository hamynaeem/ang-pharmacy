import { Component, OnInit, effect } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MedicineService } from '../../services/medicine.service';
import { Router } from '@angular/router';

@Component({
  selector: 'app-browse',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './browse.component.html',
  styleUrl: './browse.component.css'
})
export class BrowseComponent implements OnInit {
  meds: any[] = [];
  query = '';
  constructor(private ms: MedicineService, private router: Router) {}
  ngOnInit() {
    effect(() => {
      this.meds = this.ms.medicines();
    });
  }

  async onSearch() {
    if (!this.query) return this.ms.loadAll();
    this.meds = await this.ms.search(this.query);
  }

  view(id: string) {
    this.router.navigate(['/medicine', id]);
  }
}

