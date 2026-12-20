package expo.modules.pharmaceylonhome

import android.content.Context
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.core.graphics.drawable.IconCompat

/**
 * Phone plan Phase 4 item 4: long-press the app icon for Approvals (the Work list) or Stock
 * search. The app sets them after sign-in, by what the person may open, and clears them at
 * sign-out. Each one only opens the app.
 */
object HomeShortcuts {
  fun set(context: Context, ids: List<String>) {
    val shortcuts = ids.mapNotNull { id ->
      when (id) {
        "work" -> ShortcutInfoCompat.Builder(context, "work")
          .setShortLabel(context.getString(R.string.pharmaceylon_shortcut_work))
          .setLongLabel(context.getString(R.string.pharmaceylon_shortcut_work_long))
          .setIcon(IconCompat.createWithResource(context, R.drawable.pharmaceylon_shortcut_work))
          .setIntent(openAppIntent(context, OPEN_WORK_URL))
          .build()
        "stock-search" -> ShortcutInfoCompat.Builder(context, "stock-search")
          .setShortLabel(context.getString(R.string.pharmaceylon_shortcut_stock))
          .setLongLabel(context.getString(R.string.pharmaceylon_shortcut_stock_long))
          .setIcon(IconCompat.createWithResource(context, R.drawable.pharmaceylon_shortcut_stock))
          .setIntent(openAppIntent(context, OPEN_STOCK_SEARCH_URL))
          .build()
        else -> null
      }
    }
    if (shortcuts.isEmpty()) {
      ShortcutManagerCompat.removeAllDynamicShortcuts(context)
    } else {
      ShortcutManagerCompat.setDynamicShortcuts(context, shortcuts)
    }
  }
}
