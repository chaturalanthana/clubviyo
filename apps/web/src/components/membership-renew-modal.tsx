import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { addBillingCycle } from '@cluberp/shared';
import { Button, DateInput, FormField, Modal, SelectInput, feedback } from '@cluberp/ui';
import { api, ApiClientError } from '../api.js';

export type RenewableMember = {
  id: string;
  code: string;
  firstName: string;
  lastName: string;
};

type PlanOption = {
  id: string;
  name: string;
  fee: string;
  billingCycle: 'monthly' | 'quarterly' | 'annual' | string;
};

type OptionsResponse = {
  plans: PlanOption[];
  paymentMethods: Array<{ id: string; name: string }>;
  currency: string;
};

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

function formatDate(value: string) {
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function MembershipRenewModal({
  open,
  members,
  onOpenChange,
  onCompleted,
}: {
  open: boolean;
  members: RenewableMember[];
  onOpenChange: (open: boolean) => void;
  onCompleted: () => void;
}) {
  const [planId, setPlanId] = useState('');
  const [paidOn, setPaidOn] = useState(todayIso);
  const [paymentMethodId, setPaymentMethodId] = useState('');
  const options = useQuery({
    queryKey: ['member-subscription-options'],
    queryFn: () => api<OptionsResponse>('/v1/members/subscription-options'),
    enabled: open,
  });
  const plans = options.data?.plans ?? [];
  const selectedPlan = plans.find((plan) => plan.id === planId) ?? plans[0];
  const endDate = useMemo(() => {
    if (!selectedPlan || !paidOn) return '';
    const cycle = selectedPlan.billingCycle;
    if (cycle !== 'monthly' && cycle !== 'quarterly' && cycle !== 'annual') return '';
    return addBillingCycle(paidOn, cycle);
  }, [paidOn, selectedPlan]);

  useEffect(() => {
    if (!open) return;
    setPaidOn(todayIso());
    setPaymentMethodId('');
  }, [open]);

  useEffect(() => {
    if (!planId && plans[0]?.id) setPlanId(plans[0].id);
  }, [planId, plans]);

  const renew = useMutation({
    mutationFn: () =>
      api<{ processed: number; emailed: number; endDate: string; planName: string }>('/v1/members/subscriptions/renew', {
        method: 'POST',
        body: JSON.stringify({
          memberIds: members.map((member) => member.id),
          planId: selectedPlan?.id,
          paidOn,
          paymentMethodId: paymentMethodId || null,
        }),
      }),
    onSuccess: (result) => {
      feedback.success(
        result.processed === 1
          ? `Subscription recorded. Membership expires on ${formatDate(result.endDate)}.`
          : `${result.processed} subscriptions recorded. Memberships expire on ${formatDate(result.endDate)}.`,
      );
      onCompleted();
      onOpenChange(false);
    },
    onError: (error) => {
      if (error instanceof ApiClientError) feedback.fromApi(error.body);
      else feedback.error('Could not record the subscription payment.');
    },
  });

  const title = members.length === 1 ? 'Record subscription payment' : `Record subscription payment · ${members.length} members`;

  return (
    <Modal open={open} title={title} onOpenChange={onOpenChange} className="w-[min(560px,94vw)]">
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (!selectedPlan) {
            feedback.error('Select a membership plan.');
            return;
          }
          if (!paidOn) {
            feedback.error('Paid date is required.');
            return;
          }
          renew.mutate();
        }}
      >
        <div className="rounded-xl border border-[var(--color-line)] bg-[var(--color-bg)] px-4 py-3 text-sm text-[var(--color-ink)]">
          {members.length === 1 ? (
            <p>
              {members[0]?.firstName} {members[0]?.lastName} <span className="text-[var(--color-muted)]">({members[0]?.code})</span>
            </p>
          ) : (
            <p>
              {members.length} members selected. Each member will receive the same plan, paid date, and calculated expiry.
            </p>
          )}
        </div>

        <FormField label="Membership plan" htmlFor="renew-plan" required>
          <SelectInput id="renew-plan" value={selectedPlan?.id ?? ''} onChange={(event) => setPlanId(event.target.value)}>
            {plans.map((plan) => (
              <option key={plan.id} value={plan.id}>
                {plan.name} · {plan.fee} {options.data?.currency ?? 'LKR'} · {plan.billingCycle}
              </option>
            ))}
          </SelectInput>
        </FormField>

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Paid date" htmlFor="renew-paid-on" required>
            <DateInput id="renew-paid-on" value={paidOn} onChange={(event) => setPaidOn(event.target.value)} />
          </FormField>
          <FormField label="Payment method" htmlFor="renew-method">
            <SelectInput id="renew-method" value={paymentMethodId} onChange={(event) => setPaymentMethodId(event.target.value)}>
              <option value="">Not specified</option>
              {(options.data?.paymentMethods ?? []).map((method) => (
                <option key={method.id} value={method.id}>
                  {method.name}
                </option>
              ))}
            </SelectInput>
          </FormField>
        </div>

        <div className="grid gap-3 rounded-xl border border-[var(--color-line)] bg-[var(--color-bg)] p-4 sm:grid-cols-3">
          <div>
            <div className="text-xs font-semibold uppercase tracking-wide text-[var(--color-muted)]">Amount</div>
            <div className="mt-1 text-sm font-semibold text-[var(--color-ink)]">
              {selectedPlan ? `${selectedPlan.fee} ${options.data?.currency ?? 'LKR'}` : '—'}
            </div>
          </div>
          <div>
            <div className="text-xs font-semibold uppercase tracking-wide text-[var(--color-muted)]">Valid from</div>
            <div className="mt-1 text-sm font-semibold text-[var(--color-ink)]">{paidOn ? formatDate(paidOn) : '—'}</div>
          </div>
          <div>
            <div className="text-xs font-semibold uppercase tracking-wide text-[var(--color-muted)]">Expires on</div>
            <div className="mt-1 text-sm font-semibold text-[var(--color-ink)]">{endDate ? formatDate(endDate) : '—'}</div>
          </div>
        </div>

        <p className="text-sm text-[var(--color-muted)]">
          Income records will be created automatically, and each member with an email address will receive a payment confirmation.
        </p>

        <div className="flex justify-end gap-2 border-t border-[var(--color-line)] pt-4">
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" disabled={renew.isPending || members.length === 0 || !selectedPlan}>
            {renew.isPending ? 'Recording...' : 'Record payment'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
