import React, { useCallback, useEffect, useState } from 'react';
import {
  BarChart,
  Bar,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from 'recharts';
import { BarChart3, Download, Filter, RefreshCw, TrendingUp, Users } from 'lucide-react';
import type { AdminAnalyticsData, Department } from '../types.ts';
import { api } from '../lib/api.ts';

interface AdminAnalyticsViewProps {
  departments: Department[];
}

export function AdminAnalyticsView({ departments }: AdminAnalyticsViewProps) {
  const [departmentId, setDepartmentId] = useState<string>('');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [data, setData] = useState<AdminAnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getAdminAnalytics({
        department_id: departmentId ? Number(departmentId) : undefined,
        date_from: dateFrom || undefined,
        date_to: dateTo || undefined,
      });
      setData(res.analytics);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load analytics.');
    } finally {
      setLoading(false);
    }
  }, [departmentId, dateFrom, dateTo]);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  const clearFilters = () => {
    setDepartmentId('');
    setDateFrom('');
    setDateTo('');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0B2A63]">Institutional Analytics</h1>
          <p className="text-sm text-slate-600 mt-1">
            Real-time database metrics across all 14 departments, uploads, approvals, downloads, and student requests.
          </p>
        </div>
        <button
          type="button"
          onClick={loadAnalytics}
          disabled={loading}
          className="h-9 px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-[#0B2A63] inline-flex items-center gap-1.5 self-start sm:self-auto cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh Data</span>
        </button>
      </div>

      {/* Filters */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 mb-3">
          <Filter className="w-3.5 h-3.5 text-[#0B2A63]" />
          <span>Filter Analytics by Department &amp; Date Range</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">Department</label>
            <select
              value={departmentId}
              onChange={(e) => setDepartmentId(e.target.value)}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm"
            >
              <option value="">All 14 Departments</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">From Date</label>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">To Date</label>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm"
            />
          </div>
          <div className="flex items-end">
            <button
              type="button"
              onClick={clearFilters}
              disabled={!departmentId && !dateFrom && !dateTo}
              className="w-full h-10 px-4 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 disabled:opacity-50 text-xs font-semibold text-slate-700 cursor-pointer"
            >
              Reset Filters
            </button>
          </div>
        </div>
      </section>

      {error && (
        <div className="p-4 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">{error}</div>
      )}

      {loading && !data ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center text-sm text-slate-500">
          Computing real-time metrics from database...
        </div>
      ) : data ? (
        <>
          {/* Summary KPI Grid */}
          <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4">
            {[
              { label: 'Total Students', value: data.summary.total_students, sub: `${data.summary.total_active_accounts} active total`, tone: 'text-[#0B2A63]' },
              { label: 'Total Faculty', value: data.summary.total_faculty, sub: `${data.summary.unverified_accounts} unverified`, tone: 'text-[#0B2A63]' },
              { label: 'Resources Uploaded', value: data.summary.resources_uploaded, sub: `${data.summary.approved_resources} approved`, tone: 'text-[#1565C0]' },
              { label: 'Pending / Rejected', value: `${data.summary.pending_resources} / ${data.summary.rejected_resources}`, sub: `${data.summary.archived_resources} archived`, tone: 'text-amber-700' },
              { label: 'Downloads & Requests', value: data.summary.total_downloads, sub: `${data.summary.student_resource_requests} student requests`, tone: 'text-emerald-700' },
            ].map((card) => (
              <div key={card.label} className="bg-white border border-slate-200 rounded-xl p-4">
                <p className="text-xs font-medium text-slate-500">{card.label}</p>
                <p className={`text-2xl font-bold font-mono tabular-nums mt-1 ${card.tone}`}>{card.value}</p>
                <p className="text-[11px] text-slate-500 mt-1">{card.sub}</p>
              </div>
            ))}
          </section>

          {/* Charts Row */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Monthly Upload Activity */}
            <section className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="flex items-center gap-2 mb-4">
                <TrendingUp className="w-4 h-4 text-[#0B2A63]" />
                <h2 className="text-sm font-bold text-[#0B2A63]">Monthly Upload Activity</h2>
              </div>
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={data.monthly_upload_activity} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748B' }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748B' }} />
                    <Tooltip
                      contentStyle={{ fontSize: '12px', borderRadius: '8px', borderColor: '#E2E8F0' }}
                    />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <Area type="monotone" dataKey="uploads" name="Total Uploads" stroke="#0B2A63" fill="#DBEAFE" strokeWidth={2} />
                    <Area type="monotone" dataKey="approved" name="Approved" stroke="#059669" fill="#D1FAE5" strokeWidth={2} />
                    <Area type="monotone" dataKey="pending" name="Pending" stroke="#D97706" fill="#FEF3C7" strokeWidth={2} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </section>

            {/* Department-wise Resource Counts */}
            <section className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="flex items-center gap-2 mb-4">
                <BarChart3 className="w-4 h-4 text-[#0B2A63]" />
                <h2 className="text-sm font-bold text-[#0B2A63]">Department-wise Resources</h2>
              </div>
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={data.department_resource_counts}
                    margin={{ top: 8, right: 12, left: -16, bottom: 24 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="code" tick={{ fontSize: 10, fill: '#475569' }} angle={-35} textAnchor="end" interval={0} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748B' }} />
                    <Tooltip
                      contentStyle={{ fontSize: '12px', borderRadius: '8px', borderColor: '#E2E8F0' }}
                      labelFormatter={(code) => {
                        const match = data.department_resource_counts.find((d) => d.code === code);
                        return match ? `${match.name} (${match.code})` : String(code);
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <Bar dataKey="approved_count" name="Approved" stackId="a" fill="#0B2A63" radius={[0, 0, 0, 0]} />
                    <Bar dataKey="pending_count" name="Pending" stackId="a" fill="#E5A812" />
                    <Bar dataKey="rejected_count" name="Rejected" stackId="a" fill="#DC2626" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>
          </div>

          {/* Most Downloaded & Most Active Departments */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-2">
                <Download className="w-4 h-4 text-[#0B2A63]" />
                <h2 className="text-sm font-bold text-[#0B2A63]">Most Downloaded Resources</h2>
              </div>
              {data.most_downloaded_resources.length === 0 ? (
                <p className="p-6 text-xs text-slate-500">No resources match the current filter.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600 uppercase">
                        <th className="py-2.5 px-4">Resource</th>
                        <th className="py-2.5 px-4">Department</th>
                        <th className="py-2.5 px-4 text-right">Downloads</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {data.most_downloaded_resources.map((r) => (
                        <tr key={r.id}>
                          <td className="py-2.5 px-4">
                            <p className="font-semibold text-slate-900">{r.title}</p>
                            <p className="text-[11px] text-slate-500">
                              {r.subject_code} · {r.category_name} · {r.academic_year} · v{r.version}
                            </p>
                          </td>
                          <td className="py-2.5 px-4 text-slate-600">{r.department_name}</td>
                          <td className="py-2.5 px-4 text-right font-mono font-bold text-[#0B2A63] tabular-nums">
                            {r.download_count}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-2">
                <Users className="w-4 h-4 text-[#0B2A63]" />
                <h2 className="text-sm font-bold text-[#0B2A63]">Most Active Departments</h2>
              </div>
              {data.most_active_departments.length === 0 ? (
                <p className="p-6 text-xs text-slate-500">No department activity found for this filter.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600 uppercase">
                        <th className="py-2.5 px-4">Department</th>
                        <th className="py-2.5 px-4 text-right">Uploads</th>
                        <th className="py-2.5 px-4 text-right">Downloads</th>
                        <th className="py-2.5 px-4 text-right">Requests</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {data.most_active_departments.map((d) => (
                        <tr key={d.department_id}>
                          <td className="py-2.5 px-4">
                            <span className="font-mono font-semibold text-[#0B2A63] mr-2">{d.code}</span>
                            <span className="text-slate-800 font-medium">{d.name}</span>
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">{d.uploads}</td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-700 font-semibold">
                            {d.downloads}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">{d.requests}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        </>
      ) : null}
    </div>
  );
}
