import React from 'react';
import { Document, Page, Text, View, StyleSheet, type TextProps } from '@react-pdf/renderer';

const styles = StyleSheet.create({
  page: {
    padding: 36,
    fontSize: 10,
    fontFamily: 'Helvetica',
    color: 'rgb(26, 26, 26)',
    lineHeight: 1.35,
  },
  header: { marginBottom: 12, textAlign: 'center' },
  name: {
    fontSize: 17,
    fontFamily: 'Helvetica-Bold',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  contact: { fontSize: 9, marginTop: 4, color: 'rgb(68, 68, 68)' },
  section: {
    marginTop: 10,
    borderBottomWidth: 0.5,
    borderBottomColor: 'rgb(170, 170, 170)',
    paddingBottom: 2,
  },
  sectionTitle: {
    fontSize: 10,
    fontFamily: 'Helvetica-Bold',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  itemHeader: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 5 },
  itemTitle: { fontFamily: 'Helvetica-Bold' },
  bullet: { flexDirection: 'row', marginTop: 2, paddingLeft: 8 },
  bulletDot: { width: 8, fontSize: 10 },
  bulletText: { flex: 1 },
});

function asString(val: unknown): string {
  return typeof val === 'string' ? val.trim() : '';
}

function extractBulletText(b: unknown): string {
  if (typeof b === 'string') return b.trim();
  if (b && typeof b === 'object' && 'text' in b) {
    return asString((b as { text?: unknown }).text);
  }
  return '';
}

export function TraceA4PdfDocument({ data }: { data: Record<string, unknown> }) {
  const contactObj =
    data.contact && typeof data.contact === 'object'
      ? (data.contact as Record<string, unknown>)
      : {};

  const fullName =
    asString(data.full_name) || asString(contactObj.name) || 'Candidate Resume';
  const email = asString(data.email) || asString(contactObj.email);
  const phone = asString(data.phone) || asString(contactObj.phone);
  const links = Array.isArray(data.links)
    ? data.links.map((l) => asString(l)).filter(Boolean)
    : [asString(contactObj.location), asString(contactObj.github), asString(contactObj.linkedin)].filter(Boolean);

  const summary = asString(data.summary);
  const skills = Array.isArray(data.skills)
    ? data.skills.map((s) => asString(s)).filter(Boolean)
    : [];
  const education = Array.isArray(data.education)
    ? (data.education as Record<string, unknown>[])
    : [];
  const experience = Array.isArray(data.experience)
    ? (data.experience as Record<string, unknown>[])
    : [];
  const projects = Array.isArray(data.projects)
    ? (data.projects as Record<string, unknown>[])
    : [];

  return (
    <Document>
      <Page size="A4" style={styles.page}>
        <View style={styles.header}>
          <Text style={styles.name}>{fullName}</Text>
          <Text style={styles.contact}>
            {[email, phone, ...links].filter(Boolean).join(' | ')}
          </Text>
        </View>

        {summary && (
          <View>
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Summary</Text>
            </View>
            <Text style={{ marginTop: 4 }}>{summary}</Text>
          </View>
        )}

        {skills.length > 0 && (
          <View>
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Skills</Text>
            </View>
            <Text style={{ marginTop: 4 }}>{skills.join(', ')}</Text>
          </View>
        )}

        {experience.length > 0 && (
          <View>
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Experience</Text>
            </View>
            {experience.map((exp, idx) => {
              const role = asString(exp.role) || asString(exp.title);
              const company = asString(exp.company);
              const duration =
                asString(exp.duration) ||
                [asString(exp.startDate) || asString(exp.start), asString(exp.endDate) || asString(exp.end)]
                  .filter(Boolean)
                  .join(' - ');
              const bullets = Array.isArray(exp.bullets)
                ? exp.bullets.map(extractBulletText).filter(Boolean)
                : [];

              return (
                <View key={`exp-${idx}`} style={{ marginTop: 4 }}>
                  <View style={styles.itemHeader}>
                    <Text style={styles.itemTitle}>
                      {[role, company].filter(Boolean).join(' — ')}
                    </Text>
                    <Text>{duration}</Text>
                  </View>
                  {bullets.map((b, bIdx) => (
                    <View key={`exp-${idx}-b-${bIdx}`} style={styles.bullet}>
                      <PdfRichBullet text={b} style={styles.bulletText} />
                    </View>
                  ))}
                </View>
              );
            })}
          </View>
        )}

        {projects.length > 0 && (
          <View>
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Projects</Text>
            </View>
            {projects.map((proj, idx) => {
              const name = asString(proj.name);
              const techList = Array.isArray(proj.tech_stack)
                ? proj.tech_stack
                : Array.isArray(proj.tech)
                  ? proj.tech
                  : [];
              const stack = techList.map((t) => asString(t)).filter(Boolean).join(', ');
              const bullets = Array.isArray(proj.bullets)
                ? proj.bullets.map(extractBulletText).filter(Boolean)
                : [];

              return (
                <View key={`proj-${idx}`} style={{ marginTop: 4 }}>
                  <View style={styles.itemHeader}>
                    <Text style={styles.itemTitle}>
                      {stack ? `${name} (${stack})` : name}
                    </Text>
                  </View>
                  {bullets.map((b, bIdx) => (
                    <View key={`proj-${idx}-b-${bIdx}`} style={styles.bullet}>
                      <PdfRichBullet text={b} style={styles.bulletText} />
                    </View>
                  ))}
                </View>
              );
            })}
          </View>
        )}

        {education.length > 0 && (
          <View>
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Education</Text>
            </View>
            {education.map((edu, idx) => {
              const institution = asString(edu.institution) || asString(edu.school);
              const degree = asString(edu.degree);
              const branch = asString(edu.branch);
              const year = edu.grad_year
                ? String(edu.grad_year)
                : asString(edu.year) || asString(edu.graduation_year);
              return (
                <View key={`edu-${idx}`} style={styles.itemHeader}>
                  <Text style={styles.itemTitle}>
                    {[degree, branch, institution].filter(Boolean).join(' — ')}
                  </Text>
                  <Text>{year}</Text>
                </View>
              );
            })}
          </View>
        )}
      </Page>
    </Document>
  );
}

export function PdfRichBullet({
  text,
  style,
}: {
  text: string;
  style?: TextProps['style'];
}) {
  const segments = text.split(/(\*\*[^*]+\*\*)/g);
  return (
    <Text style={style}>
      •{' '}
      {segments.map((seg, i) => {
        if (seg.startsWith('**') && seg.endsWith('**') && seg.length > 4) {
          return (
            <Text key={i} style={{ fontFamily: 'Helvetica-Bold' }}>
              {seg.slice(2, -2)}
            </Text>
          );
        }
        return <Text key={i}>{seg}</Text>;
      })}
    </Text>
  );
}
