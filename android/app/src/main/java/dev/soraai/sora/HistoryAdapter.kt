package dev.soraai.sora

import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.TextView
import androidx.recyclerview.widget.RecyclerView
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

class HistoryAdapter(
    private val onOpen: (Api.ChatRef) -> Unit,
    private val onDelete: (Api.ChatRef) -> Unit
) : RecyclerView.Adapter<HistoryAdapter.Holder>() {

    private val items = ArrayList<Api.ChatRef>()
    private val dateFormat = SimpleDateFormat("d MMM yyyy, HH:mm", Locale.getDefault())

    fun setAll(list: List<Api.ChatRef>) {
        items.clear()
        items.addAll(list)
        notifyDataSetChanged()
    }

    fun remove(id: String) {
        val index = items.indexOfFirst { it.id == id }
        if (index < 0) return
        items.removeAt(index)
        notifyItemRemoved(index)
    }

    override fun getItemCount(): Int = items.size

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): Holder =
        Holder(LayoutInflater.from(parent.context).inflate(R.layout.item_chat, parent, false))

    override fun onBindViewHolder(holder: Holder, position: Int) {
        val item = items[position]
        holder.title.text = item.title.ifBlank { "Chat" }
        holder.date.text = when {
            item.updatedAt <= 0 -> ""
            else -> stamp(holder.itemView.context, item.updatedAt * 1000L)
        }
        holder.itemView.setOnClickListener { onOpen(item) }
        holder.itemView.setOnLongClickListener {
            onDelete(item)
            true
        }
    }

    /** Today 14:32, Yesterday 09:05, then the date: each chat shows when it actually last changed. */
    private fun stamp(context: android.content.Context, millis: Long): String {
        val time = SimpleDateFormat("HH:mm", Locale.getDefault()).format(Date(millis))
        val then = java.util.Calendar.getInstance().apply { timeInMillis = millis }
        val today = java.util.Calendar.getInstance()
        if (sameDay(then, today)) return context.getString(R.string.today_at, time)
        val yesterday = java.util.Calendar.getInstance().apply { add(java.util.Calendar.DAY_OF_YEAR, -1) }
        if (sameDay(then, yesterday)) return context.getString(R.string.yesterday_at, time)
        return dateFormat.format(Date(millis))
    }

    private fun sameDay(a: java.util.Calendar, b: java.util.Calendar): Boolean =
        a.get(java.util.Calendar.YEAR) == b.get(java.util.Calendar.YEAR) &&
            a.get(java.util.Calendar.DAY_OF_YEAR) == b.get(java.util.Calendar.DAY_OF_YEAR)

    class Holder(view: View) : RecyclerView.ViewHolder(view) {
        val title: TextView = view.findViewById(R.id.title)
        val date: TextView = view.findViewById(R.id.date)
    }
}
