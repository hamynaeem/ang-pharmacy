import { Injectable } from '@angular/core';
import { deleteObject, getBlob, ref, uploadBytes } from 'firebase/storage';
import { deleteDoc, doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { FirebaseService } from './firebase.service';
import type { Prescription } from '../models/prescription.model';

@Injectable({ providedIn: 'root' })
export class PrescriptionService {
  constructor(private firebase: FirebaseService) {}

  async uploadPrescription(userId: string, file: File): Promise<Prescription> {
    if (file.size === 0 || file.size > 10 * 1024 * 1024) throw new Error('Prescription files must be smaller than 10 MB.');
    if (!['application/pdf', 'image/jpeg', 'image/png'].includes(file.type)) {
      throw new Error('Upload a PDF, JPEG, or PNG prescription.');
    }
    this.firebase.requireConfigured();
    const storage = this.firebase.storage();
    const store = this.firebase.firestore();
    if (!storage || !store) throw new Error('Firebase Storage and Firestore are required to upload a prescription.');

    const id = crypto.randomUUID();
    const storagePath = `prescriptions/${userId}/${id}`;
    const storageRef = ref(storage, storagePath);
    await uploadBytes(storageRef, file, { contentType: file.type });
    const rec: Prescription = {
      id,
      userId,
      fileName: file.name,
      storagePath,
      contentType: file.type,
      size: file.size,
      createdAt: Date.now()
    };
    try {
      await setDoc(doc(store, 'prescriptions', id), { ...rec, createdAt: serverTimestamp() });
    } catch (error) {
      await deleteObject(storageRef);
      throw error;
    }
    return rec;
  }

  async previewPrescription(prescription: Prescription): Promise<Blob> {
    this.firebase.requireConfigured();
    const storage = this.firebase.storage();
    if (!storage) throw new Error('Firebase Storage is unavailable.');
    return getBlob(ref(storage, prescription.storagePath), 10 * 1024 * 1024);
  }

  async deletePrescription(id: string): Promise<void> {
    this.firebase.requireConfigured();
    const store = this.firebase.firestore();
    const storage = this.firebase.storage();
    if (!store || !storage) throw new Error('Firebase Storage and Firestore are required to delete a prescription.');
    const prescriptionRef = doc(store, 'prescriptions', id);
    const snapshot = await getDoc(prescriptionRef);
    if (!snapshot.exists()) return;
    const storagePath = snapshot.get('storagePath');
    if (typeof storagePath !== 'string') throw new Error('Prescription metadata is missing its storage path.');
    await deleteObject(ref(storage, storagePath));
    await deleteDoc(prescriptionRef);
  }
}
