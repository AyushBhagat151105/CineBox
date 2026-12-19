import React from 'react';
import { Redirect } from 'expo-router';

/**
 * Legacy Watchlist route consolidated into Library's Saved tab to avoid duplicate UIs.
 */
export default function FavoritesScreen() {
  return <Redirect href={{ pathname: '/(tabs)/downloads', params: { tab: 'saved' } }} />;
}
