import { Toaster, toast } from 'sonner';
import type { ApiErrorBody } from '@cluberp/shared';

const UUID_RE = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;

function readableError(message: string) {
  const cleaned = message.replace(UUID_RE, ' ').replace(/\s{2,}/g, ' ').trim();
  return cleaned || 'Something went wrong.';
}

export function FeedbackToaster() {
  return <Toaster position="top-center" offset={20} richColors closeButton />;
}

export const feedback = {
  success(message: string) {
    toast.success(message);
  },
  warning(message: string) {
    toast.warning(message);
  },
  error(message: string) {
    toast.error(readableError(message));
  },
  fromApi(error: ApiErrorBody) {
    const fields = error.fields ? ` ${Object.values(error.fields).join(' ')}` : '';
    toast.error(readableError(`${error.message}${fields}`));
  },
  progress(message: string) {
    return toast.loading(message);
  },
};
