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
        holder.date.text = if (item.updatedAt > 0) {
            dateFormat.format(Date(item.updatedAt * 1000L))
        } else {
            ""
        }
        holder.itemView.setOnClickListener { onOpen(item) }
        holder.itemView.setOnLongClickListener {
            onDelete(item)
            true
        }
    }

    class Holder(view: View) : RecyclerView.ViewHolder(view) {
        val title: TextView = view.findViewById(R.id.title)
        val date: TextView = view.findViewById(R.id.date)
    }
}
