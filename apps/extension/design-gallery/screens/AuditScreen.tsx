import {
  Badge,
  Button,
  CategoryPills,
  CheckItem,
  CheckList,
  CopyButton,
  CopyField,
  CopyFieldList,
  GlassCard,
  Icon,
  List,
  ListItem,
  Rating,
  Section,
  Stat,
  StatGrid,
} from '@/components/ui';
import { auditChecklist, auditFields, auditLinks, business } from '../data';

export function AuditToolbar() {
  return (
    <>
      <Button size="sm" variant="ghost" iconStart={<Icon name="printer" size={14} />}>
        Report (PDF)
      </Button>
      <Button size="sm" iconStart={<Icon name="refresh" size={14} />}>
        Refresh
      </Button>
    </>
  );
}

/** The Audit tab with an open profile. */
export function AuditScreen() {
  const passed = auditChecklist.filter((item) => item.status === 'pass').length;
  return (
    <>
      <GlassCard as="section" aria-labelledby="audit-name" className="grid gap-3">
        <div className="grid gap-1">
          <p className="ui-eyebrow">Basic audit</p>
          <h2 id="audit-name" className="text-title font-semibold tracking-tight">
            {business.name}
          </h2>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <Rating value={business.rating} count={business.reviewCount} />
            <Badge tone="ok" icon={<Icon name="shield" size={12} />}>
              Claimed
            </Badge>
          </div>
        </div>
        <CategoryPills
          label="Categories"
          primary={business.primaryCategory}
          secondary={business.secondaryCategories}
        />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-caption text-ink-3">Read from the page’s own data</p>
          <Button size="sm" variant="ghost" iconStart={<Icon name="ai" size={14} />}>
            Find categories
          </Button>
        </div>
      </GlassCard>

      <StatGrid>
        <Stat label="Checklist" value={passed} unit={`/ ${auditChecklist.length}`} />
        <Stat label="Reviews" value={business.reviewCount} />
        <Stat label="Rating" value={business.rating.toFixed(1)} tone="ok" />
      </StatGrid>

      <Section title="Identifiers" card={{ padding: 'none' }}>
        <CopyFieldList>
          {auditFields.map((field) => (
            <CopyField
              key={field.label}
              label={field.label}
              value={field.value}
              plain={field.plain}
              onCopy={() => undefined}
            />
          ))}
        </CopyFieldList>
      </Section>

      <Section title="Links" card={{ padding: 'none' }}>
        <List density="compact">
          {auditLinks.map((link) => (
            <ListItem
              key={link.label}
              lead={<Icon name="external" size={14} className="text-ink-3" />}
              trail={
                link.href ? (
                  <CopyButton value={link.href} label={link.label} onCopy={() => undefined} />
                ) : (
                  <Badge>Not available</Badge>
                )
              }
            >
              {link.href ? (
                <a className="ui-link" href={link.href} target="_blank" rel="noopener noreferrer">
                  {link.label}
                </a>
              ) : (
                <span className="text-ink-3">{link.label}</span>
              )}
            </ListItem>
          ))}
        </List>
      </Section>

      <Section
        title="Checklist"
        actions={
          <Badge tone="brand" className="ui-num">
            {passed} of {auditChecklist.length}
          </Badge>
        }
        card
      >
        <CheckList>
          {auditChecklist.map((item) => (
            <CheckItem key={item.label} status={item.status} note={item.note}>
              {item.label}
            </CheckItem>
          ))}
        </CheckList>
      </Section>
    </>
  );
}
