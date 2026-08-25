import { Shell } from "@/components/shell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { parseRange, type SP } from "@/lib/filters";

const PATH = "/how-it-works";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm leading-relaxed text-muted-foreground">
        {children}
      </CardContent>
    </Card>
  );
}

const Code = ({ children }: { children: React.ReactNode }) => (
  <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground">
    {children}
  </code>
);

export default async function HowItWorks({ searchParams }: { searchParams: Promise<SP> }) {
  const range = parseRange(await searchParams);
  return (
    <Shell path={PATH} title="How it's built" range={range} hideControls>
      <div className="space-y-6">
        <Section title="What this is">
          <p>
            A CRM dashboard on BigQuery. HubSpot connects through Detrics, Detrics writes the raw
            deals table into a BigQuery dataset, three views organise it, and this Next.js app reads
            from there.
          </p>
          <p>
            <strong className="text-foreground">HubSpot already has reports.</strong> What it does
            not have is your CRM in the same database as your ad spend, your email marketing and
            your website. That is what changes when deals live in BigQuery: you can join them with
            any other source and ask questions the portal cannot answer.
          </p>
        </Section>

        <Section title="The path the data takes">
          <pre className="overflow-x-auto rounded-md bg-muted p-4 font-mono text-xs leading-relaxed text-foreground">
            {`HubSpot
   │  OAuth via Detrics
   ▼
Detrics warehouse transfer   (daily)
   ▼
BigQuery · hubspot_deals     (raw table, one row per deal)
   ▼
v_deals · v_pipeline_snapshots · master_deals    (sql/crm.sql)
   ▼
Next.js  /  ·  /deals  ·  /cycle  ·  /sources  ·  /reps`}
          </pre>
        </Section>

        <Section title="The three views, and why there are three">
          <p>
            All three come from the same table and answer different questions. Folding them into one
            would force a single grain and lose the other two readings.
          </p>
          <ul className="ml-4 list-disc space-y-2">
            <li>
              <Code>v_deals</Code>: one row per deal, with the most recent snapshot already pinned.
              This is the detail: what you see in <Code>/deals</Code> and the base for everything
              else.
            </li>
            <li>
              <Code>v_pipeline_snapshots</Code>: how much open pipeline there was each day, by
              stage. This is the history, and it only exists if the transfer runs in append mode.
            </li>
            <li>
              <Code>master_deals</Code>: grain <Code>date × portal × source</Code>. This is the time
              series that feeds the KPIs and the charts.
            </li>
          </ul>
        </Section>

        <Section title="A deal has two dates, and they are two different things">
          <p>
            The day it is created it generates <strong className="text-foreground">pipeline</strong>
            . The day it closes it generates <strong className="text-foreground">revenue</strong>.
            Months can pass between the two.
          </p>
          <p>
            Adding both against the same date is the classic CRM reporting mistake: it makes a month
            with many new opportunities look like a month of heavy billing. That is why{" "}
            <Code>master_deals</Code> stacks two CTEs, each against its own date, and every metric in
            the app knows which one it is looking at.
          </p>
          <p>
            The practical consequence shows up in the date filter: in <Code>/deals</Code> it runs on
            the create date, so open deals stay in view.
          </p>
        </Section>

        <Section title="Why the transfer runs in append mode">
          <p>
            HubSpot returns the <em>current</em> state of each deal. There is no way to ask it what
            stage a deal was in last month: that history does not exist in the API.
          </p>
          <p>
            With <Code>full_append</Code> each sync leaves a whole copy of the table, and history is
            built by stacking snapshots. In exchange, every view over that table{" "}
            <strong className="text-foreground">has to pin the most recent copy</strong> of each deal
            with a <Code>QUALIFY ROW_NUMBER()</Code>, or every aggregate comes out multiplied by the
            number of syncs. That QUALIFY lives in <Code>v_deals</Code>, and it is the most important
            line in the SQL.
          </p>
        </Section>

        <Section title="The won flag comes from HubSpot, never from the stage">
          <p>
            It is tempting to read <Code>deal_stage_name</Code> and look for the word
            &ldquo;Won&rdquo;. That breaks the moment someone renames a stage, creates a new
            pipeline, or the portal is in another language.
          </p>
          <p>
            A deal counts as won if HubSpot set <Code>deal_closed_won_date</Code> or an amount in{" "}
            <Code>deal_amount_closed_won</Code>. That field is managed by the platform, not by an
            editable label.
          </p>
        </Section>

        <Section title="The colors are not decorative">
          <p>
            The portal axis uses fixed hues assigned per entity,{" "}
            <strong className="text-foreground">never cycled</strong>: removing a portal from the
            filter does not repaint the other, so a comparison between two screenshots holds.
          </p>
          <p>
            Breakdowns with many categories (sources, reps, stages) use a single hue. The axis
            already identifies each bar, so hue would encode nothing, and cycling five tones fails
            the color-blindness tests. Won against lost does use two colors, because there is real
            polarity there.
          </p>
        </Section>

        <Section title="How to run it on your own data">
          <p>
            The repo&rsquo;s <Code>README.md</Code> has the full walkthrough: create the transfer in
            Detrics, apply the views with <Code>node scripts/apply-sql.js</Code>, create the service
            account and deploy on Vercel.
          </p>
          <p>
            There is no project or dataset written anywhere in the code. It all comes from two
            environment variables, <Code>BQ_DATASET</Code> and the credential. The only file holding
            your data is <Code>lib/portals.ts</Code>, and that is your portal names.
          </p>
        </Section>
      </div>
    </Shell>
  );
}
