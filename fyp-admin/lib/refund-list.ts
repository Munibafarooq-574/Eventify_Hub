export type RefundListParams = {
  status?: string | string[];
  search?: string | string[];
  page?: string | string[];
  pageSize?: string | string[];
};

export const refundFilters = [
  { label: 'All', value: 'ALL' },
  { label: 'Pending', value: 'PENDING' },
  { label: 'Processing', value: 'PROCESSING' },
  { label: 'Refunded', value: 'REFUNDED' },
  { label: 'Rejected', value: 'REJECTED' },
  { label: 'No refund due', value: 'NO_REFUND_DUE' },
] as const;

export function refundListParams(params: RefundListParams) {
  const first = (value?: string | string[]) => Array.isArray(value) ? value[0] : value;
  const requestedStatus = first(params.status)?.toUpperCase();
  const status = refundFilters.find(filter => filter.value === requestedStatus)?.value ?? 'ALL';
  const search = first(params.search)?.trim().slice(0, 254) ?? '';
  const pageSize = first(params.pageSize) === '10' ? 10 : 20;
  const pageNumber = Number(first(params.page));
  const page = Number.isSafeInteger(pageNumber) && pageNumber > 0 &&
    Number.isSafeInteger((pageNumber - 1) * pageSize) ? pageNumber : 1;
  return { status, search, pageSize, page };
}

export function refundListQuery({ status, search, pageSize, page }: ReturnType<typeof refundListParams>) {
  const query = new URLSearchParams();
  if (status !== 'ALL') query.set('status', status);
  if (search) query.set('search', search);
  if (pageSize !== 20) query.set('pageSize', String(pageSize));
  if (page > 1) query.set('page', String(page));
  return query;
}

export function refundsUrl(params: ReturnType<typeof refundListParams>) {
  const query = refundListQuery(params).toString();
  return query ? `/refunds?${query}` : '/refunds';
}
