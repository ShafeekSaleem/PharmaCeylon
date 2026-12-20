package expo.modules.pharmaceylonhome

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.text.format.DateUtils
import android.view.View
import android.widget.RemoteViews
import java.text.DateFormat

/** Where the widget and the Work shortcut open; the app turns it into the Work tab after unlock. */
const val OPEN_WORK_URL = "pharmaceylon://open/work"
const val OPEN_STOCK_SEARCH_URL = "pharmaceylon://open/stock-search"

fun openAppIntent(context: Context, url: String): Intent =
  Intent(Intent.ACTION_VIEW, Uri.parse(url))
    .setPackage(context.packageName)
    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)

/**
 * Phone plan Phase 4 item 4: "3 decisions waiting", a count only (D5), as the app last wrote it.
 * Tapping it opens Work. It never reads anything itself, so after sign-out it asks to sign in.
 */
class DecisionsWidgetProvider : AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, appWidgetIds: IntArray) {
    for (id in appWidgetIds) update(context, manager, id)
  }

  companion object {
    fun refreshAll(context: Context) {
      val manager = AppWidgetManager.getInstance(context)
      val ids = manager.getAppWidgetIds(ComponentName(context, DecisionsWidgetProvider::class.java))
      for (id in ids) update(context, manager, id)
    }

    private fun update(context: Context, manager: AppWidgetManager, id: Int) {
      val state = WidgetState.load(context)
      val views = RemoteViews(context.packageName, R.layout.pharmaceylon_decisions_widget)
      if (state.signedIn) {
        views.setTextViewText(R.id.pharmaceylon_widget_count, state.decisions.toString())
        views.setTextViewText(
          R.id.pharmaceylon_widget_label,
          context.resources.getQuantityString(R.plurals.pharmaceylon_widget_waiting, state.decisions),
        )
        val updated = if (state.updatedAt > 0) {
          DateUtils.formatSameDayTime(
            state.updatedAt,
            System.currentTimeMillis(),
            DateFormat.SHORT,
            DateFormat.SHORT,
          ).toString()
        } else {
          ""
        }
        val detail = listOf(state.scope, updated).filter { it.isNotBlank() }.joinToString(" · ")
        views.setTextViewText(R.id.pharmaceylon_widget_detail, detail)
        views.setViewVisibility(R.id.pharmaceylon_widget_count, View.VISIBLE)
        views.setViewVisibility(
          R.id.pharmaceylon_widget_detail,
          if (detail.isEmpty()) View.GONE else View.VISIBLE,
        )
      } else {
        views.setViewVisibility(R.id.pharmaceylon_widget_count, View.GONE)
        views.setTextViewText(
          R.id.pharmaceylon_widget_label,
          context.getString(R.string.pharmaceylon_widget_signed_out),
        )
        views.setViewVisibility(R.id.pharmaceylon_widget_detail, View.GONE)
      }
      val pending = PendingIntent.getActivity(
        context,
        0,
        openAppIntent(context, OPEN_WORK_URL),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
      )
      views.setOnClickPendingIntent(R.id.pharmaceylon_widget_root, pending)
      manager.updateAppWidget(id, views)
    }
  }
}
