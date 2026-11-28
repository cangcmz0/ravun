import { useMemo } from 'react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { money, orderTotal } from '@/lib/ravun-data'

/* eslint-disable @typescript-eslint/no-explicit-any */

// Son 6 ayın cirosu (iptaller hariç)
export function Overview({ orders }: { orders: any[] }) {
  const data = useMemo(() => {
    const now = new Date()
    const months = Array.from({ length: 6 }, (_, i) => {
      const d = new Date(now.getFullYear(), now.getMonth() - 5 + i, 1)
      return { key: `${d.getFullYear()}-${d.getMonth()}`, name: d.toLocaleDateString('tr-TR', { month: 'short' }), total: 0 }
    })
    const index = new Map(months.map((m, i) => [m.key, i]))
    orders
      .filter((o) => o.status !== 'cancelled')
      .forEach((o) => {
        const c = new Date(o.createdAt || 0)
        const i = index.get(`${c.getFullYear()}-${c.getMonth()}`)
        if (i !== undefined) months[i].total += orderTotal(o)
      })
    return months
  }, [orders])

  if (!data.some((d) => d.total > 0)) {
    return <div className='text-muted-foreground flex h-[200px] items-center justify-center text-sm'>Son 6 ayda henüz ciro yok.</div>
  }

  return (
    <ResponsiveContainer width='100%' height={220}>
      <BarChart data={data} margin={{ top: 8, right: 4, left: -8, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke='var(--border)' />
        <XAxis dataKey='name' stroke='var(--muted-foreground)' fontSize={12} tickLine={false} axisLine={false} />
        <YAxis
          stroke='var(--muted-foreground)'
          fontSize={11}
          tickLine={false}
          axisLine={false}
          width={48}
          tickFormatter={(v: number) => (v >= 1000 ? `${Math.round(v / 1000)}B` : String(v))}
        />
        <Tooltip
          cursor={{ fill: 'var(--muted)', opacity: 0.5 }}
          formatter={(v) => [money(Number(v)), 'Ciro']}
          contentStyle={{ background: 'var(--popover)', border: '1px solid var(--border)', borderRadius: 10, fontSize: 13 }}
        />
        <Bar dataKey='total' radius={[6, 6, 0, 0]} fill='var(--chart-2)' maxBarSize={44} />
      </BarChart>
    </ResponsiveContainer>
  )
}
