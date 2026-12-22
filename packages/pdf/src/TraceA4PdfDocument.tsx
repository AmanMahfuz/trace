import React from 'react';
import path from 'path';
import {
  Document,
  Page,
  Text,
  View,
  Link,
  StyleSheet,
  Font,
  type TextProps,
} from '@react-pdf/renderer';
import {
  buildResumeView,
  splitTextByKeywords,
  stripMarkdownBold,
  type ResumeDocument,
  type ResumeViewSection,
} from '@/lib/schemas';

const fontBase =
  typeof window === 'undefined'
    ? path.join(process.cwd(), 'public', 'fonts')
    : '/fonts';

Font.register({
  family: 'NotoSans',
  fonts: [
    { src: path.join(fontBase, 'NotoSans-Regular.ttf'), fontWeight: 'normal' },
    { src: path.join(fontBase, 'NotoSans-Bold.ttf'), fontWeight: 'bold' },
  ],
});

Font.register({
  family: 'NotoSansDevanagari',
  fonts: [
    { src: path.join(fontBase, 'NotoSansDevanagari-Regular.ttf'), fontWeight: 'normal' },
    { src: path.join(fontBase, 'NotoSansDevanagari-Bold.ttf'), fontWeight: 'bold' },
  ],
});

const baseStyles = StyleSheet.create({
  header: { marginBottom: 8, textAlign: 'center' },
  name: {
    fontSize: 16.5,
    fontFamily: 'Helvetica-Bold',
    letterSpacing: 0.3,
    lineHeight: 1.25,
  },
  roleTitle: {
    fontSize: 10,
    color: 'rgb(71, 85, 105)',
    marginTop: 5,
    lineHeight: 1.3,
  },
  contactRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    marginTop: 5,
    fontSize: 8.8,
    color: 'rgb(51, 65, 85)',
  },
  contactLink: {
    fontSize: 8.8,
    color: 'rgb(0, 92, 85)',
    textDecoration: 'none',
  },
  section: {
    marginTop: 9,
    borderBottomWidth: 0.6,
    borderBottomColor: 'rgb(148, 163, 184)',
    paddingBottom: 2,
  },
  sectionTitle: {
    fontSize: 9.8,
    fontFamily: 'Helvetica-Bold',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  itemHeader: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 4.5, gap: 12 },
  itemTitle: { fontFamily: 'Helvetica-Bold', flexShrink: 1, paddingRight: 8 },
  itemSub: { fontSize: 8.8, color: 'rgb(71, 85, 105)', marginTop: 1 },
  itemMeta: { fontSize: 8.8, color: 'rgb(71, 85, 105)', textAlign: 'right', flexShrink: 0 },
  bullet: { flexDirection: 'row', marginTop: 2, paddingLeft: 6 },
  bulletText: { flex: 1 },
  boldInline: { fontFamily: 'Helvetica-Bold' },
  skillLine: { marginTop: 2 },
});

export interface TraceA4LayoutPreset {
  fontSize: number;
  lineHeight: number;
  margin: number;
  sectionGap?: number;
  itemGap?: number;
  bulletGap?: number;
}

export function TraceA4PdfDocument({
  data,
  preset,
  emphasizeKeywords = false,
  highlightKeywords = [],
  seekingLine = '',
}: {
  data: ResumeDocument;
  preset?: TraceA4LayoutPreset;
  emphasizeKeywords?: boolean;
  highlightKeywords?: string[];
  seekingLine?: string;
}) {
  const layout = preset ?? data.meta?.layout ?? { fontSize: 10.5, lineHeight: 1.35, margin: 43.2 };
  const sectionGap = preset?.sectionGap ?? 9;
  const itemGap = preset?.itemGap ?? 4.5;
  const bulletGap = preset?.bulletGap ?? 2;
  const sectionStyle = { ...baseStyles.section, marginTop: sectionGap };
  const itemHeaderStyle = { ...baseStyles.itemHeader, marginTop: itemGap };
  const bulletStyle = { ...baseStyles.bullet, marginTop: bulletGap };

  const view = buildResumeView(data);

  const renderSection = (sec: ResumeViewSection): React.ReactNode => {
    if (sec.kind === 'summary') {
      return (
        <View key={sec.id}>
          <View style={sectionStyle} minPresenceAhead={48}>
            <Text style={baseStyles.sectionTitle}>{sec.title}</Text>
          </View>
          <Text style={{ marginTop: 4 }}>
            <PdfRichText
              text={sec.text}
              keywords={highlightKeywords}
              emphasize={emphasizeKeywords}
            />
          </Text>
        </View>
      );
    }

    if (sec.kind === 'skills') {
      return (
        <View key={sec.id}>
          <View style={sectionStyle} minPresenceAhead={48}>
            <Text style={baseStyles.sectionTitle}>{sec.title}</Text>
          </View>
          {sec.groups.length > 1 ? (
            sec.groups.map((g) => (
              <Text key={g.key} style={baseStyles.skillLine}>
                <Text style={baseStyles.boldInline}>{g.label}: </Text>
                {g.items.map((i) => i.name).join(', ')}
              </Text>
            ))
          ) : (
            <Text style={{ marginTop: 4 }}>{sec.flatSkills.map((s) => s.name).join(', ')}</Text>
          )}
        </View>
      );
    }

    if (sec.kind === 'experience') {
      return (
        <View key={sec.id}>
          <View style={sectionStyle} minPresenceAhead={48}>
            <Text style={baseStyles.sectionTitle}>{sec.title}</Text>
          </View>
          {sec.items.map((exp) => (
            <View key={exp.id} wrap={false} style={{ marginTop: itemGap }}>
              <View style={itemHeaderStyle}>
                <Text style={baseStyles.itemTitle}>{exp.headerLeft}</Text>
                {exp.dates ? <Text style={baseStyles.itemMeta}>{` ${exp.dates}`}</Text> : null}
              </View>
              {exp.subtitleLine ? <Text style={baseStyles.itemSub}>{exp.subtitleLine}</Text> : null}
              {exp.bullets.map((b) => (
                <View key={b.id} style={bulletStyle}>
                  <PdfRichBullet
                    text={b.text}
                    keywords={highlightKeywords}
                    emphasize={emphasizeKeywords}
                    style={baseStyles.bulletText}
                  />
                </View>
              ))}
            </View>
          ))}
        </View>
      );
    }

    if (sec.kind === 'projects') {
      return (
        <View key={sec.id}>
          <View style={sectionStyle} minPresenceAhead={48}>
            <Text style={baseStyles.sectionTitle}>{sec.title}</Text>
          </View>
          {sec.items.map((proj) => (
            <View key={proj.id} wrap={false} style={{ marginTop: itemGap }}>
              <View style={itemHeaderStyle}>
                <Text style={baseStyles.itemTitle}>{proj.headerLeft}</Text>
                {proj.dates ? <Text style={baseStyles.itemMeta}>{proj.dates}</Text> : null}
              </View>
              {proj.description ? (
                <Text style={baseStyles.itemSub}>
                  <PdfRichText
                    text={proj.description}
                    keywords={highlightKeywords}
                    emphasize={emphasizeKeywords}
                  />
                </Text>
              ) : null}
              {proj.links.length > 0 ? (
                <View style={{ flexDirection: 'row', gap: 10, marginTop: 1 }}>
                  {proj.links.map((l) => (
                    <Link key={l.href} src={l.href} style={baseStyles.contactLink}>
                      {l.label}
                    </Link>
                  ))}
                </View>
              ) : null}
              {proj.bullets.map((b) => (
                <View key={b.id} style={bulletStyle}>
                  <PdfRichBullet
                    text={b.text}
                    keywords={highlightKeywords}
                    emphasize={emphasizeKeywords}
                    style={baseStyles.bulletText}
                  />
                </View>
              ))}
            </View>
          ))}
        </View>
      );
    }

    if (sec.kind === 'education') {
      return (
        <View key={sec.id}>
          <View style={sectionStyle} minPresenceAhead={48}>
            <Text style={baseStyles.sectionTitle}>{sec.title}</Text>
          </View>
          {sec.items.map((edu) => (
            <View key={edu.id} wrap={false} style={{ marginTop: itemGap }}>
              <View style={itemHeaderStyle}>
                <Text style={baseStyles.itemTitle}>{edu.headerLeft}</Text>
                {edu.dates ? <Text style={baseStyles.itemMeta}>{edu.dates}</Text> : null}
              </View>
              {edu.subtitleLine ? <Text style={baseStyles.itemSub}>{edu.subtitleLine}</Text> : null}
            </View>
          ))}
        </View>
      );
    }

    if (sec.kind === 'certifications') {
      return (
        <View key={sec.id}>
          <View style={sectionStyle} minPresenceAhead={48}>
            <Text style={baseStyles.sectionTitle}>{sec.title}</Text>
          </View>
          {sec.items.map((cert) => (
            <View key={cert.id} style={bulletStyle}>
              <PdfRichBullet text={cert.text} style={baseStyles.bulletText} />
            </View>
          ))}
        </View>
      );
    }

    if (sec.kind === 'achievements') {
      return (
        <View key={sec.id}>
          <View style={sectionStyle} minPresenceAhead={48}>
            <Text style={baseStyles.sectionTitle}>{sec.title}</Text>
          </View>
          {sec.items.map((ach) => (
            <View key={ach.id} style={bulletStyle}>
              <PdfRichBullet text={ach.text} style={baseStyles.bulletText} />
            </View>
          ))}
        </View>
      );
    }

    return null;
  };

  return (
    <Document>
      <Page
        size="A4"
        style={{
          padding: layout.margin,
          fontFamily: 'Helvetica',
          fontSize: layout.fontSize,
          lineHeight: layout.lineHeight,
          color: 'rgb(15, 23, 42)',
        }}
      >
        <View style={baseStyles.header}>
          <Text style={baseStyles.name}>{renderMixedScript(view.header.name, true)}</Text>
          {view.header.title ? (
            <Text style={baseStyles.roleTitle}>{renderMixedScript(view.header.title, false)}</Text>
          ) : null}
          {seekingLine.trim() ? (
            <Text
              style={{
                fontSize: 8.6,
                fontFamily: 'Helvetica-Oblique',
                color: 'rgb(0, 92, 85)',
                marginTop: 1.5,
              }}
            >
              {renderMixedScript(seekingLine.trim(), false)}
            </Text>
          ) : null}
          {view.header.contactParts.length > 0 && (() => {
            const infoParts = view.header.contactParts.filter(
              (p) => !p.href || p.href.startsWith('mailto:')
            );
            const linkParts = view.header.contactParts.filter(
              (p) => Boolean(p.href && !p.href.startsWith('mailto:'))
            );
            return (
              <>
                {infoParts.length > 0 && (
                  <View style={baseStyles.contactRow}>
                    {infoParts.map((part, idx) => (
                      <React.Fragment key={`info-${part.text}-${idx}`}>
                        {idx > 0 && <Text>  •  </Text>}
                        {part.href ? (
                          <Link src={part.href} style={baseStyles.contactLink}>
                            {part.text}
                          </Link>
                        ) : (
                          <Text>{part.text}</Text>
                        )}
                      </React.Fragment>
                    ))}
                  </View>
                )}
                {linkParts.length > 0 && (
                  <View style={[baseStyles.contactRow, { marginTop: 2 }]}>
                    {linkParts.map((part, idx) => (
                      <React.Fragment key={`link-${part.text}-${idx}`}>
                        {idx > 0 && <Text>  •  </Text>}
                        <Link src={part.href!} style={baseStyles.contactLink}>
                          {part.text}
                        </Link>
                      </React.Fragment>
                    ))}
                  </View>
                )}
              </>
            );
          })()}
        </View>

        {view.sections.map((sec) => renderSection(sec))}

        {view.extras.map((ext) => (
          <View key={ext.id}>
            <View style={sectionStyle} minPresenceAhead={48}>
              <Text style={baseStyles.sectionTitle}>{ext.title}</Text>
            </View>
            {ext.lines.map((line, lIdx) => (
              <View key={`${ext.id}-${lIdx}`} style={bulletStyle}>
                <PdfRichBullet text={line} style={baseStyles.bulletText} />
              </View>
            ))}
          </View>
        ))}
      </Page>
    </Document>
  );
}

function renderMixedScript(text: string, isBold = false) {
  return text
    .split(/([\u0900-\u097F]+|[^\x00-\xFF\u2013\u2014\u2018\u2019\u201C\u201D\u2022\u2026]+)/g)
    .map((part, idx) => {
      if (!part) return null;
      if (/[\u0900-\u097F]/.test(part)) {
        return (
          <Text
            key={idx}
            style={{ fontFamily: 'NotoSansDevanagari', fontWeight: isBold ? 'bold' : 'normal' }}
          >
            {part}
          </Text>
        );
      }
      if (/[^\x00-\xFF\u2013\u2014\u2018\u2019\u201C\u201D\u2022\u2026]/.test(part)) {
        return (
          <Text
            key={idx}
            style={{ fontFamily: 'NotoSans', fontWeight: isBold ? 'bold' : 'normal' }}
          >
            {part}
          </Text>
        );
      }
      return part;
    });
}

export function PdfRichText({
  text,
  keywords = [],
  emphasize = false,
}: {
  text: string;
  keywords?: string[];
  emphasize?: boolean;
}) {
  const clean = stripMarkdownBold(text);
  const segments = splitTextByKeywords(clean, keywords, emphasize);
  return (
    <>
      {segments.map((seg, i) =>
        seg.highlighted ? (
          <Text key={i} style={baseStyles.boldInline}>
            {renderMixedScript(seg.text, true)}
          </Text>
        ) : (
          <Text key={i}>{renderMixedScript(seg.text, false)}</Text>
        )
      )}
    </>
  );
}

export function PdfRichBullet({
  text,
  style,
  keywords = [],
  emphasize = false,
}: {
  text: string;
  style?: TextProps['style'];
  keywords?: string[];
  emphasize?: boolean;
}) {
  return (
    <Text style={style}>
      • <PdfRichText text={text} keywords={keywords} emphasize={emphasize} />
    </Text>
  );
}
