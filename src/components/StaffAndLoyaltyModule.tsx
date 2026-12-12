import { useCallback, useEffect, useState } from 'react';
import { Award, CheckCircle2, Clock, MessageSquare, Plus, Send, Upload } from 'lucide-react';
import { apiRequest } from '../utils/apiClient';
import { formatCurrency } from '../utils/posCalculations';

interface StaffRow {
  id: number;
  emp_code: string;
  name: string;
  phone: string;
  email: string;
  address: string;
  designation: string;
  joining_date: string;
  salary: number;
  photo_url: string;
  status: 'active' | 'inactive';
}

interface AttendanceRow {
  id: number;
  employee_id: number;
  employee_name: string;
  emp_code: string;
  designation: string;
  attendance_date: string;
  check_in: string;
  check_out: string;
  status: 'present' | 'absent' | 'late' | 'leave';
  notes: string;
}

interface SmsLogRow {
  id: number;
  recipient_phone: string;
  recipient_name: string;
  sms_type: string;
  message: string;
  gateway_provider: string;
  status: string;
  provider_response: string;
  created_at: string;
}

interface RewardLedgerRow {
  id: number;
  customer_name: string;
  customer_code: string;
  tx_type: string;
  points: number;
  balance_after: number;
  description: string;
  created_at: string;
}

export function StaffAndLoyaltyModule({
  activeTabInitial,
  settings,
  onSettingsUpdated,
}: {
  activeTabInitial: 'staff' | 'attendance' | 'sms' | 'rewards';
  settings: Record<string, string>;
  onSettingsUpdated: () => Promise<void>;
}) {
  const cur = settings.currency_symbol || '৳';
  const [tab, setTab] = useState<'staff' | 'attendance' | 'sms' | 'rewards'>(activeTabInitial);
  useEffect(() => {
    setTab(activeTabInitial);
  }, [activeTabInitial]);

  const [staff, setStaff] = useState<StaffRow[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRow[]>([]);
  const [attDate, setAttDate] = useState(new Date().toISOString().slice(0, 10));
  const [smsLogs, setSmsLogs] = useState<SmsLogRow[]>([]);
  const [rewardLedger, setRewardLedger] = useState<RewardLedgerRow[]>([]);
  const [rewardCustomers, setRewardCustomers] = useState<Array<{ id: number; name: string; customer_code: string; phone: string; reward_points: number }>>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Staff modal
  const [editingStaff, setEditingStaff] = useState<Partial<StaffRow> | null>(null);

  // SMS state
  const [smsGatewayUrl, setSmsGatewayUrl] = useState(settings.sms_gateway_url || '');
  const [smsApiKey, setSmsApiKey] = useState('');
  const [smsSenderId, setSmsSenderId] = useState(settings.sms_sender_id || 'ALPHAPOS');
  const [smsProviderName, setSmsProviderName] = useState(settings.sms_provider_name || '');
  const [smsType, setSmsType] = useState('customer_notification');
  const [smsPhone, setSmsPhone] = useState('');
  const [smsMsg, setSmsMsg] = useState('');
  const [smsBulkSelected, setSmsBulkSelected] = useState<number[]>([]);

  // Reward rules & adjust
  const [earnAmount, setEarnAmount] = useState(settings.reward_earn_amount || '100');
  const [earnPoints, setEarnPoints] = useState(settings.reward_earn_points || '1');
  const [redeemValue, setRedeemValue] = useState(settings.reward_redeem_value || '1');
  const [adjCustId, setAdjCustId] = useState<number>(0);
  const [adjType, setAdjType] = useState<'earn' | 'redeem' | 'adjust'>('earn');
  const [adjPts, setAdjPts] = useState('10');
  const [adjDesc, setAdjDesc] = useState('');

  const loadAll = useCallback(async () => {
    try {
      const [sRes, aRes, smsRes, rewRes] = await Promise.all([
        apiRequest<{ staff: StaffRow[] }>('/api/staff'),
        apiRequest<{ attendance: AttendanceRow[] }>(`/api/attendance?date=${attDate}`),
        apiRequest<{ logs: SmsLogRow[] }>('/api/sms/logs'),
        apiRequest<{ ledger: RewardLedgerRow[]; customers: Array<{ id: number; name: string; customer_code: string; phone: string; reward_points: number }> }>('/api/rewards'),
      ]);
      setStaff(sRes.staff);
      setAttendance(aRes.attendance);
      setSmsLogs(smsRes.logs);
      setRewardLedger(rewRes.ledger);
      setRewardCustomers(rewRes.customers);
      if (rewRes.customers[0]) setAdjCustId((p) => p || rewRes.customers[0].id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load staff/loyalty data.');
    }
  }, [attDate]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSaveStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingStaff) return;
    try {
      const payload = {
        name: editingStaff.name,
        phone: editingStaff.phone,
        email: editingStaff.email,
        address: editingStaff.address,
        designation: editingStaff.designation,
        joiningDate: editingStaff.joining_date,
        salary: Number(editingStaff.salary || 0),
        photoUrl: editingStaff.photo_url || '',
        status: editingStaff.status || 'active',
      };
      if (editingStaff.id) {
        await apiRequest(`/api/staff/${editingStaff.id}`, { method: 'PUT', body: JSON.stringify(payload) });
      } else {
        await apiRequest('/api/staff', { method: 'POST', body: JSON.stringify(payload) });
      }
      setEditingStaff(null);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save staff profile.');
    }
  };

  const handleMarkAttendance = async (employeeId: number, status: 'present' | 'absent' | 'late' | 'leave', isCheckOut = false) => {
    const nowTime = new Date().toTimeString().slice(0, 5);
    await apiRequest('/api/attendance/mark', {
      method: 'POST',
      body: JSON.stringify({
        employeeId,
        attendanceDate: attDate,
        checkIn: !isCheckOut && (status === 'present' || status === 'late') ? nowTime : undefined,
        checkOut: isCheckOut ? nowTime : undefined,
        status,
      }),
    });
    await loadAll();
  };

  const handleSaveSmsGateway = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      await apiRequest('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({
          settings: {
            sms_gateway_url: smsGatewayUrl,
            sms_sender_id: smsSenderId,
            sms_provider_name: smsProviderName,
            ...(smsApiKey ? { sms_api_key: smsApiKey } : {}),
          },
        }),
      });
      setSmsApiKey('');
      await onSettingsUpdated();
      setNotice('SMS gateway configuration saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save SMS configuration.');
    }
  };

  const handleSendSms = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    const recipients: Array<{ phone: string; name?: string }> = [];
    if (smsType === 'bulk' || smsBulkSelected.length > 0) {
      for (const cid of smsBulkSelected) {
        const c = rewardCustomers.find((x) => x.id === cid);
        if (c?.phone) recipients.push({ phone: c.phone, name: c.name });
      }
    }
    if (smsPhone.trim()) {
      recipients.push({ phone: smsPhone.trim(), name: 'Direct Recipient' });
    }
    try {
      const res = await apiRequest<{ sentCount: number; failedCount: number }>('/api/sms/send', {
        method: 'POST',
        body: JSON.stringify({ recipients, smsType, message: smsMsg }),
      });
      setNotice(`SMS dispatch finished: ${res.sentCount} sent, ${res.failedCount} failed.`);
      setSmsMsg('');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'SMS dispatch failed.');
      await loadAll();
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
          <button type="button" onClick={() => setTab('staff')} className={`px-3.5 py-1.5 text-xs font-semibold rounded-md ${tab === 'staff' ? 'bg-white text-slate-900' : 'text-slate-600'}`}>
            Staff Directory ({staff.length})
          </button>
          <button type="button" onClick={() => setTab('attendance')} className={`px-3.5 py-1.5 text-xs font-semibold rounded-md ${tab === 'attendance' ? 'bg-white text-slate-900' : 'text-slate-600'}`}>
            Daily Attendance
          </button>
          <button type="button" onClick={() => setTab('sms')} className={`px-3.5 py-1.5 text-xs font-semibold rounded-md ${tab === 'sms' ? 'bg-white text-slate-900' : 'text-slate-600'}`}>
            SMS Gateway & Logs
          </button>
          <button type="button" onClick={() => setTab('rewards')} className={`px-3.5 py-1.5 text-xs font-semibold rounded-md ${tab === 'rewards' ? 'bg-white text-slate-900' : 'text-slate-600'}`}>
            Reward Points
          </button>
        </div>

        {tab === 'staff' && (
          <button
            type="button"
            onClick={() => setEditingStaff({ name: '', designation: 'Sales Associate', joining_date: new Date().toISOString().slice(0, 10), salary: 20000, status: 'active' })}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-emerald-700 text-white rounded-lg"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Staff
          </button>
        )}
      </div>

      {error && <div role="alert" className="p-3 text-xs bg-red-50 border border-red-200 text-red-700 rounded-lg">{error}</div>}
      {notice && <div className="p-3 text-xs bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-lg flex items-center gap-2"><CheckCircle2 className="w-4 h-4" />{notice}</div>}

      {tab === 'staff' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="py-3 px-4 font-semibold">Code</th>
                  <th className="py-3 px-4 font-semibold">Staff Member</th>
                  <th className="py-3 px-4 font-semibold">Designation</th>
                  <th className="py-3 px-4 font-semibold">Phone</th>
                  <th className="py-3 px-4 font-semibold">Joining Date</th>
                  <th className="py-3 px-4 font-semibold text-right">Salary</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                  <th className="py-3 px-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {staff.map((st) => (
                  <tr key={st.id}>
                    <td className="py-3 px-4 font-mono-num">{st.emp_code}</td>
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2.5">
                        {st.photo_url ? (
                          <img src={st.photo_url} alt={st.name} referrerPolicy="no-referrer" className="w-8 h-8 rounded-full object-cover border border-slate-200" />
                        ) : (
                          <div className="w-8 h-8 rounded-full bg-slate-200 flex items-center justify-center text-[10px] font-bold text-slate-700">
                            {st.name.slice(0, 2).toUpperCase()}
                          </div>
                        )}
                        <div>
                          <div className="font-semibold text-slate-900">{st.name}</div>
                          <div className="text-[11px] text-slate-500">{st.email}</div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-slate-700">{st.designation}</td>
                    <td className="py-3 px-4 font-mono-num text-slate-600">{st.phone}</td>
                    <td className="py-3 px-4 font-mono-num text-slate-600">{st.joining_date}</td>
                    <td className="py-3 px-4 text-right font-mono-num font-semibold">{formatCurrency(st.salary, cur)}</td>
                    <td className="py-3 px-4 capitalize">{st.status}</td>
                    <td className="py-3 px-4 text-right space-x-2">
                      <button type="button" onClick={() => setEditingStaff(st)} className="px-2.5 py-1 border border-slate-300 rounded hover:bg-slate-50">
                        Edit
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'attendance' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-emerald-700" />
              <h3 className="text-sm font-semibold text-slate-900">Daily Attendance Sheet</h3>
            </div>
            <input type="date" value={attDate} onChange={(e) => setAttDate(e.target.value)} className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg" />
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="py-3 px-4 font-semibold">Staff</th>
                  <th className="py-3 px-4 font-semibold">Designation</th>
                  <th className="py-3 px-4 font-semibold">Check In</th>
                  <th className="py-3 px-4 font-semibold">Check Out</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                  <th className="py-3 px-4 font-semibold text-right">Mark Attendance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {staff.filter((s) => s.status === 'active').map((st) => {
                  const rec = attendance.find((a) => a.employee_id === st.id);
                  return (
                    <tr key={st.id}>
                      <td className="py-3 px-4 font-semibold text-slate-900">{st.name} <span className="font-mono-num text-slate-500">({st.emp_code})</span></td>
                      <td className="py-3 px-4 text-slate-600">{st.designation}</td>
                      <td className="py-3 px-4 font-mono-num">{rec?.check_in || '—'}</td>
                      <td className="py-3 px-4 font-mono-num">{rec?.check_out || '—'}</td>
                      <td className="py-3 px-4 capitalize font-semibold">{rec?.status || 'unmarked'}</td>
                      <td className="py-3 px-4 text-right space-x-1 whitespace-nowrap">
                        <button type="button" onClick={() => void handleMarkAttendance(st.id, 'present')} className="px-2 py-1 bg-emerald-700 text-white rounded">Check In</button>
                        <button type="button" onClick={() => void handleMarkAttendance(st.id, rec?.status || 'present', true)} className="px-2 py-1 bg-slate-900 text-white rounded">Check Out</button>
                        <button type="button" onClick={() => void handleMarkAttendance(st.id, 'late')} className="px-2 py-1 border border-amber-300 text-amber-800 rounded">Late</button>
                        <button type="button" onClick={() => void handleMarkAttendance(st.id, 'leave')} className="px-2 py-1 border border-slate-300 text-slate-700 rounded">Leave</button>
                        <button type="button" onClick={() => void handleMarkAttendance(st.id, 'absent')} className="px-2 py-1 border border-red-200 text-red-700 rounded">Absent</button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'sms' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-5 space-y-4 text-xs">
            <form onSubmit={handleSaveSmsGateway} className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5"><MessageSquare className="w-4 h-4" /> SMS Gateway Configuration</h3>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Provider Name</label>
                <input value={smsProviderName} onChange={(e) => setSmsProviderName(e.target.value)} placeholder="e.g. SSL Wireless / BulkSMSBD" className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">HTTPS Gateway Endpoint URL</label>
                <input value={smsGatewayUrl} onChange={(e) => setSmsGatewayUrl(e.target.value)} placeholder="https://api.sms-provider.example/v1/send" className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">API Key / Token</label>
                  <input type="password" value={smsApiKey} onChange={(e) => setSmsApiKey(e.target.value)} placeholder={settings.sms_api_key_configured === 'true' ? 'Configured (enter to rotate)' : 'Enter API key'} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Sender ID</label>
                  <input value={smsSenderId} onChange={(e) => setSmsSenderId(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num" />
                </div>
              </div>
              <button type="submit" className="w-full py-2 font-semibold bg-slate-900 text-white rounded-lg">Save Gateway Settings</button>
            </form>

            <form onSubmit={handleSendSms} className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
              <h3 className="text-sm font-bold text-slate-900">Compose & Dispatch SMS</h3>
              <select value={smsType} onChange={(e) => setSmsType(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white">
                <option value="customer_notification">Customer Notification</option>
                <option value="promotional">Promotional SMS</option>
                <option value="sales">Sales SMS</option>
                <option value="payment">Payment Notification</option>
                <option value="due_reminder">Due Reminder</option>
                <option value="bulk">Bulk Customer SMS</option>
              </select>
              <input value={smsPhone} onChange={(e) => setSmsPhone(e.target.value)} placeholder="Recipient Phone (+88017...)" className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num" />
              {smsType === 'bulk' && (
                <div className="max-h-28 overflow-y-auto border border-slate-200 rounded-lg p-2 space-y-1">
                  {rewardCustomers.map((c) => (
                    <label key={c.id} className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={smsBulkSelected.includes(c.id)}
                        onChange={(e) =>
                          setSmsBulkSelected((prev) => (e.target.checked ? [...prev, c.id] : prev.filter((id) => id !== c.id)))
                        }
                      />
                      <span>{c.name} ({c.phone || 'no phone'})</span>
                    </label>
                  ))}
                </div>
              )}
              <textarea required rows={3} value={smsMsg} onChange={(e) => setSmsMsg(e.target.value)} placeholder="Write SMS message..." className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
              <button type="submit" className="w-full inline-flex items-center justify-center gap-1.5 py-2 font-semibold bg-emerald-700 text-white rounded-lg">
                <Send className="w-3.5 h-3.5" />
                Send via Live Gateway
              </button>
            </form>
          </div>

          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 font-semibold text-sm text-slate-900">SMS Delivery History</div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <th className="py-2.5 px-4 font-semibold">Recipient</th>
                    <th className="py-2.5 px-4 font-semibold">Type</th>
                    <th className="py-2.5 px-4 font-semibold">Message</th>
                    <th className="py-2.5 px-4 font-semibold">Gateway Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {smsLogs.map((l) => (
                    <tr key={l.id}>
                      <td className="py-2.5 px-4 font-mono-num">{l.recipient_phone}</td>
                      <td className="py-2.5 px-4 capitalize">{l.sms_type.replace('_', ' ')}</td>
                      <td className="py-2.5 px-4 text-slate-600 max-w-xs truncate">{l.message}</td>
                      <td className={`py-2.5 px-4 font-semibold uppercase ${l.status === 'sent' ? 'text-emerald-700' : 'text-red-700'}`}>
                        {l.status}
                        <div className="text-[10px] font-normal text-slate-500 truncate max-w-[180px]">{l.provider_response}</div>
                      </td>
                    </tr>
                  ))}
                  {smsLogs.length === 0 && (
                    <tr><td colSpan={4} className="py-8 text-center text-slate-500">No SMS logs recorded yet.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'rewards' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 text-xs">
          <div className="lg:col-span-4 space-y-4">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await apiRequest('/api/settings', {
                  method: 'PUT',
                  body: JSON.stringify({
                    settings: {
                      reward_earn_amount: earnAmount,
                      reward_earn_points: earnPoints,
                      reward_redeem_value: redeemValue,
                    },
                  }),
                });
                await onSettingsUpdated();
                setNotice('Reward rules updated.');
              }}
              className="bg-white border border-slate-200 rounded-xl p-4 space-y-3"
            >
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5"><Award className="w-4 h-4 text-emerald-700" /> Reward Rules</h3>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Spend Amount per Earn Unit ({cur})</label>
                <input type="number" min={1} value={earnAmount} onChange={(e) => setEarnAmount(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num" />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Points Awarded per Unit</label>
                <input type="number" min={0} value={earnPoints} onChange={(e) => setEarnPoints(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num" />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Discount Value per 1 Point ({cur})</label>
                <input type="number" min={0} step="0.1" value={redeemValue} onChange={(e) => setRedeemValue(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num" />
              </div>
              <button type="submit" className="w-full py-2 font-semibold bg-slate-900 text-white rounded-lg">Save Rules</button>
            </form>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await apiRequest('/api/rewards/adjust', {
                  method: 'POST',
                  body: JSON.stringify({ customerId: adjCustId, txType: adjType, points: Number(adjPts), description: adjDesc }),
                });
                setAdjDesc('');
                await loadAll();
              }}
              className="bg-white border border-slate-200 rounded-xl p-4 space-y-3"
            >
              <h3 className="text-sm font-bold text-slate-900">Earn / Redeem / Adjust Points</h3>
              <select value={adjCustId} onChange={(e) => setAdjCustId(Number(e.target.value))} className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white">
                {rewardCustomers.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.reward_points} pts)</option>)}
              </select>
              <div className="grid grid-cols-2 gap-2">
                <select value={adjType} onChange={(e) => setAdjType(e.target.value as 'earn' | 'redeem' | 'adjust')} className="px-3 py-2 border border-slate-300 rounded-lg bg-white">
                  <option value="earn">Earn (+)</option>
                  <option value="redeem">Redeem (-)</option>
                  <option value="adjust">Adjust (+/-)</option>
                </select>
                <input type="number" required value={adjPts} onChange={(e) => setAdjPts(e.target.value)} className="px-3 py-2 border border-slate-300 rounded-lg font-mono-num" />
              </div>
              <input placeholder="Description" value={adjDesc} onChange={(e) => setAdjDesc(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
              <button type="submit" className="w-full py-2 font-semibold bg-emerald-700 text-white rounded-lg">Update Customer Points</button>
            </form>
          </div>

          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 font-semibold text-sm text-slate-900">Loyalty Points History</div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <th className="py-2.5 px-4 font-semibold">Date</th>
                    <th className="py-2.5 px-4 font-semibold">Customer</th>
                    <th className="py-2.5 px-4 font-semibold">Type</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Points</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Balance</th>
                    <th className="py-2.5 px-4 font-semibold">Note</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rewardLedger.map((r) => (
                    <tr key={r.id}>
                      <td className="py-2.5 px-4 font-mono-num text-slate-500">{r.created_at}</td>
                      <td className="py-2.5 px-4 font-medium text-slate-900">{r.customer_name}</td>
                      <td className="py-2.5 px-4 capitalize">{r.tx_type}</td>
                      <td className={`py-2.5 px-4 text-right font-mono-num font-semibold ${r.points >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>
                        {r.points >= 0 ? `+${r.points}` : r.points}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-num">{r.balance_after}</td>
                      <td className="py-2.5 px-4 text-slate-600">{r.description}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {editingStaff && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <form onSubmit={handleSaveStaff} className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-5 space-y-3 text-xs">
            <h3 className="text-base font-bold text-slate-900">{editingStaff.id ? 'Edit Staff Profile' : 'Add Staff Member'}</h3>
            <input required placeholder="Full Name *" value={editingStaff.name || ''} onChange={(e) => setEditingStaff({ ...editingStaff, name: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
            <div className="grid grid-cols-2 gap-3">
              <input placeholder="Designation" value={editingStaff.designation || ''} onChange={(e) => setEditingStaff({ ...editingStaff, designation: e.target.value })} className="px-3 py-2 border border-slate-300 rounded-lg" />
              <input placeholder="Phone" value={editingStaff.phone || ''} onChange={(e) => setEditingStaff({ ...editingStaff, phone: e.target.value })} className="px-3 py-2 border border-slate-300 rounded-lg" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <input type="date" value={editingStaff.joining_date || ''} onChange={(e) => setEditingStaff({ ...editingStaff, joining_date: e.target.value })} className="px-3 py-2 border border-slate-300 rounded-lg" />
              <input type="number" placeholder="Salary" value={editingStaff.salary ?? 0} onChange={(e) => setEditingStaff({ ...editingStaff, salary: Number(e.target.value) })} className="px-3 py-2 border border-slate-300 rounded-lg font-mono-num" />
            </div>
            <input placeholder="Email" value={editingStaff.email || ''} onChange={(e) => setEditingStaff({ ...editingStaff, email: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
            <input placeholder="Address" value={editingStaff.address || ''} onChange={(e) => setEditingStaff({ ...editingStaff, address: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 rounded-lg cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              Upload Photo
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  const reader = new FileReader();
                  const dataUrl = await new Promise<string>((res) => {
                    reader.onload = () => res(String(reader.result));
                    reader.readAsDataURL(file);
                  });
                  const up = await apiRequest<{ url: string }>('/api/upload-image', { method: 'POST', body: JSON.stringify({ dataUrl }) });
                  setEditingStaff({ ...editingStaff, photo_url: up.url });
                }}
              />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditingStaff(null)} className="px-4 py-2 border border-slate-300 rounded-lg">Cancel</button>
              <button type="submit" className="px-4 py-2 font-semibold bg-emerald-700 text-white rounded-lg">Save Staff</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
