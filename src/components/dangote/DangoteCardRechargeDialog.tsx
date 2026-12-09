import { useEffect, useState } from 'react';
import { CreditCard, Loader2, Users } from 'lucide-react';
import { toast } from 'sonner';
import { dangoteApi, employeeName } from '@/lib/dangote';
import type { DangoteApiResponse } from '@/types/dangote';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field, inputClass, primaryButtonClass, secondaryButtonClass } from '@/components/dangote/DangoteUI';

export interface RechargeEmploye {
  id: string;
  nom: string;
  prenom: string;
  matricule: string;
  repas_restants?: number;
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  entiteId: string;
  employe?: RechargeEmploye | null;
  onDone?: () => void;
}

const DangoteCardRechargeDialog = ({ open, onOpenChange, entiteId, employe, onDone }: Props) => {
  const [quantite, setQuantite] = useState('20');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setQuantite('20');
    setError('');
  }, [open]);

  const submit = async () => {
    const value = Math.round(Number(quantite));
    if (!Number.isFinite(value) || value < 1 || value > 500) {
      setError('Indiquez une quantité entre 1 et 500 repas.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const result = await dangoteApi<DangoteApiResponse>('card.recharge', {
        entiteId,
        employeId: employe?.id ?? null,
        quantite: value,
      });
      toast.success(result.message ?? 'Cartes rechargées.');
      onOpenChange(false);
      onDone?.();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {employe ? <CreditCard className="h-5 w-5 text-green-700" /> : <Users className="h-5 w-5 text-green-700" />}
            {employe ? 'Recharger la carte repas' : 'Recharger toutes les cartes'}
          </DialogTitle>
          <DialogDescription>
            {employe
              ? `Ajoutez des repas au bon de ${employeeName(employe)} (${employe.matricule}).`
              : 'Ajoutez des repas à tous les employés actifs de l’entité.'}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <Field label="Nombre de repas à ajouter" hint="Le solde actuel est conservé : les repas s’ajoutent.">
            <input
              className={inputClass}
              type="number"
              min={1}
              max={500}
              value={quantite}
              onChange={(event) => setQuantite(event.target.value)}
            />
          </Field>

          {employe ? (
            <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-600">
              Solde actuel : <strong>{employe.repas_restants ?? 0} repas</strong>
            </p>
          ) : null}

          {error ? <p className="rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700">{error}</p> : null}

          <div className="flex flex-wrap justify-end gap-2">
            <button className={secondaryButtonClass} onClick={() => onOpenChange(false)} disabled={busy}>
              Annuler
            </button>
            <button className={primaryButtonClass} onClick={() => void submit()} disabled={busy}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CreditCard className="h-4 w-4" />}
              Recharger
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default DangoteCardRechargeDialog;
