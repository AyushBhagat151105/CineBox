import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { THEME } from '@/constants/theme';
import { parseReleaseTags } from '@/utils';

interface ReleaseBadgeRowProps {
  releaseName?: string;
  maxTags?: number;
  excludeResolutions?: boolean;
}

export const ReleaseBadgeRow: React.FC<ReleaseBadgeRowProps> = React.memo(
  function ReleaseBadgeRow({ releaseName, maxTags = 3, excludeResolutions = false }) {
    if (!releaseName) return null;

    const { tags } = parseReleaseTags(releaseName);
    const candidateTags = excludeResolutions
      ? tags.filter((t) => t.type !== 'resolution')
      : tags;
    const visibleTags = candidateTags.slice(0, maxTags);

    if (visibleTags.length === 0) return null;

    return (
      <View style={styles.container}>
        {visibleTags.map((tag, idx) => {
          const isHighlight = tag.type === 'imax' || tag.type === 'remux' || tag.label.includes('4K');
          return (
            <View
              key={`${tag.label}_${idx}`}
              style={[styles.badgeBase, isHighlight && styles.badgeHighlight]}>
              <Text style={[styles.textBase, isHighlight && styles.textHighlight]}>
                {tag.label}
              </Text>
            </View>
          );
        })}
      </View>
    );
  }
);

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 5,
  },
  badgeBase: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: THEME.borderRadius.full,
    backgroundColor: THEME.colors.surfaceElevated,
    borderWidth: 1,
    borderColor: THEME.colors.border,
  },
  badgeHighlight: {
    borderColor: THEME.colors.primary,
  },
  textBase: {
    color: THEME.colors.textSecondary,
    fontSize: 10,
    fontWeight: '500',
  },
  textHighlight: {
    color: THEME.colors.headingLight,
  },
});
