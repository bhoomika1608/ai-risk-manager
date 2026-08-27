import { AlertTriangle, Inbox, ShieldAlert, TrendingUp } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardEyebrow,
  CardHeader,
  CardTitle,
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  FieldError,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Sheet,
  SheetBody,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/primitives';
import { RISK_BANDS, type RiskBand } from '@/types';
import { formatDelta, formatTimestamp, humaniseEnum, truncateId } from '@/lib/format';
import { formatPaise, formatPaiseCompact } from '@/lib/money';

/**
 * Visual inventory of every primitive and token, rendered once per theme so contrast
 * and severity encoding can be checked side by side. Development surface only.
 *
 * The rows below are literal component fixtures, not application data: this file is a
 * design harness and is never reachable from a product route.
 */

const BAND_VARIANT: Record<RiskBand, 'low' | 'elevated' | 'high' | 'critical'> = {
  LOW: 'low',
  ELEVATED: 'elevated',
  HIGH: 'high',
  CRITICAL: 'critical',
};

const BAND_ICON: Record<RiskBand, typeof ShieldAlert> = {
  LOW: ShieldAlert,
  ELEVATED: TrendingUp,
  HIGH: AlertTriangle,
  CRITICAL: AlertTriangle,
};

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h3 className="text-micro uppercase text-fg-3">{title}</h3>
      {children}
    </section>
  );
}

function RiskBands() {
  return (
    <Section title="Risk bands">
      <div className="flex flex-wrap items-center gap-3">
        {RISK_BANDS.map((band) => {
          const Icon = BAND_ICON[band];
          return (
            <Badge key={band} variant={BAND_VARIANT[band]} dot>
              <Icon className="size-3" aria-hidden />
              {humaniseEnum(band)}
            </Badge>
          );
        })}
      </div>
      <div className="grid grid-cols-4 gap-2">
        {RISK_BANDS.map((band) => (
          <div key={band} className="rounded-sm border border-line bg-sunken p-3" data-numeric>
            <p className="text-micro uppercase text-fg-3">{humaniseEnum(band)}</p>
            <p className="mt-1 text-h2 text-fg">
              {band === 'CRITICAL' ? 92 : band === 'HIGH' ? 74 : band === 'ELEVATED' ? 46 : 18}
            </p>
            <div
              className={
                band === 'CRITICAL'
                  ? 'mt-2 h-1 rounded-full bg-risk-critical'
                  : band === 'HIGH'
                    ? 'mt-2 h-1 rounded-full bg-risk-high'
                    : band === 'ELEVATED'
                      ? 'mt-2 h-1 rounded-full bg-risk-elevated'
                      : 'mt-2 h-1 rounded-full bg-risk-low'
              }
            />
          </div>
        ))}
      </div>
    </Section>
  );
}

function Buttons() {
  return (
    <Section title="Buttons">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary">Primary</Button>
        <Button variant="secondary">Secondary</Button>
        <Button variant="ghost">Ghost</Button>
        <Button variant="danger">Danger</Button>
        <Button variant="secondary" disabled>
          Disabled
        </Button>
      </div>
    </Section>
  );
}

function Badges() {
  return (
    <Section title="Badges and chips">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="status">Investigating</Badge>
        <Badge variant="rule">VEL_BURST_10M</Badge>
        <Badge variant="count">×3</Badge>
        <Badge variant="warning">Demo dataset</Badge>
        <span className="inline-flex h-5 items-center rounded-xs bg-evidence-bg px-1.5 font-mono text-mono-sm text-evidence-fg">
          txn_8f2a1c
        </span>
      </div>
    </Section>
  );
}

function Typography() {
  return (
    <Section title="Type scale">
      <div className="space-y-1">
        <p className="text-display text-fg" data-numeric>
          72
        </p>
        <p className="text-h1 text-fg">Page title</p>
        <p className="text-h2 text-fg">Panel title</p>
        <p className="text-h3 text-fg">Sub-section</p>
        <p className="text-body text-fg-2">Body — the default reading size for prose.</p>
        <p className="text-body-sm text-fg-2">Body small — dense table content.</p>
        <p className="text-label text-fg-2">Label</p>
        <p className="text-micro uppercase text-fg-3">Micro eyebrow</p>
        <p className="font-mono text-mono-sm text-fg-2">{truncateId('cust_31bd90a4f7e2')}</p>
      </div>
    </Section>
  );
}

function Formatting() {
  const sample = 28_450_000n;
  return (
    <Section title="Formatting">
      <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-body-sm">
        <dt className="text-fg-3">Currency, full</dt>
        <dd className="text-fg tabular">{formatPaise(sample)}</dd>
        <dt className="text-fg-3">Currency, tile</dt>
        <dd className="text-fg tabular">{formatPaiseCompact(sample)}</dd>
        <dt className="text-fg-3">Delta, worse</dt>
        <dd className="text-delta-worse tabular">{formatDelta(18)} vs. prior 7d</dd>
        <dt className="text-fg-3">Delta, better</dt>
        <dd className="text-delta-better tabular">{formatDelta(-6)} vs. prior 7d</dd>
        <dt className="text-fg-3">Delta, flat</dt>
        <dd className="text-delta-flat tabular">{formatDelta(0.4)} vs. prior 7d</dd>
        <dt className="text-fg-3">Timestamp</dt>
        <dd className="text-fg">{formatTimestamp(new Date('2026-08-22T09:02:00Z'))}</dd>
      </dl>
    </Section>
  );
}

function DataTable() {
  return (
    <Section title="Table">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Identifier</TableHead>
            <TableHead>Band</TableHead>
            <TableHead numeric>Score</TableHead>
            <TableHead numeric>Amount</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow>
            <TableCell mono>txn_8f2a1c</TableCell>
            <TableCell>
              <Badge variant="critical" dot>
                Critical
              </Badge>
            </TableCell>
            <TableCell numeric>92</TableCell>
            <TableCell numeric>{formatPaise(28_450_000n)}</TableCell>
          </TableRow>
          <TableRow data-selected="true">
            <TableCell mono>txn_9b41d0</TableCell>
            <TableCell>
              <Badge variant="elevated" dot>
                Elevated
              </Badge>
            </TableCell>
            <TableCell numeric>46</TableCell>
            <TableCell numeric>{formatPaise(129_900n)}</TableCell>
          </TableRow>
        </TableBody>
      </Table>
    </Section>
  );
}

function Overlays() {
  return (
    <Section title="Overlays">
      <div className="flex flex-wrap items-center gap-2">
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost">Hover for tooltip</Button>
            </TooltipTrigger>
            <TooltipContent>Exposure uses a published, fixed formula.</TooltipContent>
          </Tooltip>
        </TooltipProvider>

        <Dialog>
          <DialogTrigger asChild>
            <Button variant="secondary">Open dialog</Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Confirm escalation</DialogTitle>
            </DialogHeader>
            <DialogBody>
              This escalates the case to Tier 2 and is recorded in the audit log.
            </DialogBody>
            <DialogFooter>
              <Button variant="ghost">Cancel</Button>
              <Button variant="primary">Confirm</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <Sheet>
          <SheetTrigger asChild>
            <Button variant="secondary">Open sheet</Button>
          </SheetTrigger>
          <SheetContent>
            <SheetHeader>
              <SheetTitle>Record inspector</SheetTitle>
            </SheetHeader>
            <SheetBody className="text-body text-fg-2">
              Quick inspection without leaving the queue.
            </SheetBody>
          </SheetContent>
        </Sheet>
      </div>
    </Section>
  );
}

function Controls() {
  return (
    <Section title="Inputs and tabs">
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-56">
          <Label htmlFor="ks-search">Search</Label>
          <Input id="ks-search" placeholder="Transaction or customer ID" />
        </div>
        <div className="w-56">
          <Label htmlFor="ks-invalid">Rationale</Label>
          <Input id="ks-invalid" invalid defaultValue="too short" />
          <FieldError>Rationale must be at least 10 characters.</FieldError>
        </div>
        <div className="w-40">
          <Label htmlFor="ks-select">Severity</Label>
          <Select>
            <SelectTrigger id="ks-select" className="w-full">
              <SelectValue placeholder="All" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="CRITICAL">Critical</SelectItem>
              <SelectItem value="HIGH">High</SelectItem>
              <SelectItem value="MEDIUM">Medium</SelectItem>
              <SelectItem value="LOW">Low</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <Tabs defaultValue="timeline">
        <TabsList>
          <TabsTrigger value="timeline">Timeline</TabsTrigger>
          <TabsTrigger value="related">Related</TabsTrigger>
          <TabsTrigger value="evidence">Evidence</TabsTrigger>
        </TabsList>
        <TabsContent value="timeline" className="text-body text-fg-2">
          Chronological events for the subject entity.
        </TabsContent>
        <TabsContent value="related" className="text-body text-fg-2">
          Transactions linked by device, geography or timing.
        </TabsContent>
        <TabsContent value="evidence" className="text-body text-fg-2">
          Raw records behind every claim.
        </TabsContent>
      </Tabs>
    </Section>
  );
}

function States() {
  return (
    <Section title="Empty, loading and error states">
      <div className="grid grid-cols-3 gap-3">
        <Card>
          <CardContent className="flex flex-col items-start gap-1 pt-5">
            <Inbox className="size-5 text-fg-3" aria-hidden />
            <p className="text-body text-fg">No open alerts in this window.</p>
            <p className="text-body-sm text-fg-3">
              Risk signals stayed below alerting thresholds for the last 24h.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="space-y-2 pt-5">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-7 w-32" />
            <Skeleton className="h-3 w-40" />
          </CardContent>
        </Card>

        <Card className="border-warning">
          <CardContent className="space-y-1 pt-5">
            <p className="text-body text-fg">AI analysis unavailable.</p>
            <p className="text-body-sm text-fg-3">
              Risk scores and signals on this page are unaffected.
            </p>
            <Button variant="secondary" className="mt-2">
              Retry
            </Button>
          </CardContent>
        </Card>
      </div>
    </Section>
  );
}

export function TokenInventory({ themeLabel }: { themeLabel: string }) {
  return (
    <Card className="bg-base">
      <CardHeader>
        <div>
          <CardEyebrow>Theme</CardEyebrow>
          <CardTitle>{themeLabel}</CardTitle>
        </div>
      </CardHeader>
      <CardContent className="space-y-8">
        <RiskBands />
        <Buttons />
        <Badges />
        <Typography />
        <Formatting />
        <DataTable />
        <Controls />
        <Overlays />
        <States />
      </CardContent>
    </Card>
  );
}
