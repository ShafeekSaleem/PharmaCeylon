package expo.modules.pharmaceylonhome

import android.content.Context

/** What the widget shows, kept in the app's private preferences (no amounts, no names). */
data class WidgetState(
  val signedIn: Boolean,
  val decisions: Int,
  val scope: String,
  val updatedAt: Long,
) {
  companion object {
    private const val PREFS = "pharmaceylon_home_widget"

    fun save(context: Context, state: WidgetState) {
      context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        .edit()
        .putBoolean("signedIn", state.signedIn)
        .putInt("decisions", state.decisions)
        .putString("scope", state.scope)
        .putLong("updatedAt", state.updatedAt)
        .apply()
    }

    fun load(context: Context): WidgetState {
      val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
      return WidgetState(
        signedIn = prefs.getBoolean("signedIn", false),
        decisions = prefs.getInt("decisions", 0),
        scope = prefs.getString("scope", "") ?: "",
        updatedAt = prefs.getLong("updatedAt", 0L),
      )
    }
  }
}
