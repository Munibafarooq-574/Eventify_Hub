import { NextRequest, NextResponse } from 'next/server';
import { getAdminToken } from '@/lib/auth';
import { backendFetch } from '@/lib/backend';

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const token = await getAdminToken();
  if (!token) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  const { id } = await params;
  if (!/^[a-f\d]{24}$/i.test(id)) return NextResponse.json({ message: 'Invalid vendor ID.' }, { status: 400 });
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ message: 'Invalid request.' }, { status: 400 });
  }
  try {
    const response = await backendFetch(`/admin/vendors/${id}/access`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
    const data = await response.json().catch(() => ({ message: 'Unable to update vendor access.' }));
    return NextResponse.json(data, { status: response.status });
  } catch {
    return NextResponse.json({ message: 'Unable to update vendor access.' }, { status: 502 });
  }
}
