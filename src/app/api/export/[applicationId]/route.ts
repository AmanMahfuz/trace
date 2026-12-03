import { NextResponse } from 'next/server';
import React from 'react';
import { Document, Page, Text, View, StyleSheet, renderToBuffer } from '@react-pdf/renderer';
import { createClient } from '@/lib/supabase/server';

const styles = StyleSheet.create({
  page: {
    padding: 36,
    fontFamily: 'Helvetica',
    fontSize: 10,
    color: '#18181b',
    lineHeight: 1.4,
  },
  name: { fontSize: 18, fontFamily: 'Helvetica-Bold', marginBottom: 4 },
  contact: { fontSize: 9, color: '#52525b', marginBottom: 14 },
  sectionTitle: {
    fontSize: 11,
    fontFamily: 'Helvetica-Bold',
    textTransform: 'uppercase',
    borderBottomWidth: 1,
    borderBottomColor: '#d4d4d8',
    paddingBottom: 2,
    marginTop: 12,
    marginBottom: 6,
  },
  roleHeader: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 2 },
  bold: { fontFamily: 'Helvetica-Bold' },
  bullet: { flexDirection: 'row', marginBottom: 2, paddingLeft: 8 },
  bulletDot: { width: 10 },
  bulletText: { flex: 1 },
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function AtsResumePdf({ profile }: { profile: any }) {
  const contactLine = [profile.email, profile.phone, profile.location, ...(profile.links ?? [])]
    .filter(Boolean)
    .join('  |  ');

  return React.createElement(
    Document,
    null,
    React.createElement(
      Page,
      { size: 'A4', style: styles.page },
      React.createElement(Text, { style: styles.name }, profile.full_name),
      React.createElement(Text, { style: styles.contact }, contactLine),

      profile.summary &&
        React.createElement(
          View,
          null,
          React.createElement(Text, { style: styles.sectionTitle }, 'Summary'),
          React.createElement(Text, null, profile.summary)
        ),

      profile.skills?.length > 0 &&
        React.createElement(
          View,
          null,
          React.createElement(Text, { style: styles.sectionTitle }, 'Technical Skills'),
          React.createElement(Text, null, profile.skills.join(', '))
        ),

      profile.experience?.length > 0 &&
        React.createElement(
          View,
          null,
          React.createElement(Text, { style: styles.sectionTitle }, 'Experience'),
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          ...profile.experience.map((exp: any, idx: number) =>
            React.createElement(
              View,
              { key: idx, style: { marginBottom: 8 } },
              React.createElement(
                View,
                { style: styles.roleHeader },
                React.createElement(Text, { style: styles.bold }, `${exp.role} — ${exp.company}`),
                React.createElement(
                  Text,
                  { style: { fontSize: 9, color: '#52525b' } },
                  [exp.start_date, exp.end_date].filter(Boolean).join(' – ')
                )
              ),
              ...(exp.bullets ?? []).map((b: string, bIdx: number) =>
                React.createElement(
                  View,
                  { key: bIdx, style: styles.bullet },
                  React.createElement(Text, { style: styles.bulletDot }, '•'),
                  React.createElement(Text, { style: styles.bulletText }, b)
                )
              )
            )
          )
        ),

      profile.projects?.length > 0 &&
        React.createElement(
          View,
          null,
          React.createElement(Text, { style: styles.sectionTitle }, 'Projects'),
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          ...profile.projects.map((proj: any, idx: number) =>
            React.createElement(
              View,
              { key: idx, style: { marginBottom: 6 } },
              React.createElement(
                Text,
                { style: styles.bold },
                `${proj.name}${proj.tech?.length ? ` (${proj.tech.join(', ')})` : ''}`
              ),
              ...(proj.bullets ?? []).map((b: string, bIdx: number) =>
                React.createElement(
                  View,
                  { key: bIdx, style: styles.bullet },
                  React.createElement(Text, { style: styles.bulletDot }, '•'),
                  React.createElement(Text, { style: styles.bulletText }, b)
                )
              )
            )
          )
        ),

      profile.education?.length > 0 &&
        React.createElement(
          View,
          null,
          React.createElement(Text, { style: styles.sectionTitle }, 'Education'),
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          ...profile.education.map((edu: any, idx: number) =>
            React.createElement(
              Text,
              { key: idx },
              `${edu.degree} — ${edu.institution}${edu.graduation_year ? ` (${edu.graduation_year})` : ''}`
            )
          )
        )
    )
  );
}

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ applicationId: string }> }
) {
  const { applicationId } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { data: app } = await supabase
    .from('applications')
    .select('company_name, role_title, locked_resume_snapshot, canonical_profiles(parsed_json)')
    .eq('id', applicationId)
    .eq('user_id', user.id)
    .single();

  if (!app) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const resumeData =
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    app.locked_resume_snapshot ?? (app.canonical_profiles as any)?.parsed_json;

  const pdfBuffer = await renderToBuffer(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    React.createElement(AtsResumePdf, { profile: resumeData }) as any
  );

  const filename = `${app.company_name}_${app.role_title}_Resume.pdf`
    .replace(/[^a-zA-Z0-9_-]/g, '_');

  return new NextResponse(new Uint8Array(pdfBuffer), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${filename}"`,
    },
  });
}
