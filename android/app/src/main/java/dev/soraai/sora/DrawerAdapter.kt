package dev.soraai.sora

import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.ImageView
import android.widget.TextView
import androidx.recyclerview.widget.RecyclerView
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/** One line in the drawer: either a section label or a chat. */
sealed class DrawerRow {
    data class Header(val label: String, val sub: Boolean = false) : DrawerRow()
    data class Chat(val ref: Api.ChatRef, val pinned: Boolean) : DrawerRow()
}

class DrawerAdapter(
    private val onOpen: (Api.ChatRef) -> Unit,
    private val onTogglePin: (Api.ChatRef) -> Unit,
    private val onDelete: (Api.ChatRef) -> Unit,
    private val onMenu: (Api.ChatRef, Boolean) -> Unit
) : RecyclerView.Adapter<RecyclerView.ViewHolder>() {

    private val rows = ArrayList<DrawerRow>()
    private val dateFormat = SimpleDateFormat("d MMM", Locale.getDefault())

    fun setAll(list: List<DrawerRow>) {
        rows.clear()
        rows.addAll(list)
        notifyDataSetChanged()
    }

    override fun getItemCount(): Int = rows.size

    override fun getItemViewType(position: Int): Int =
        if (rows[position] is DrawerRow.Header) TYPE_HEADER else TYPE_CHAT

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): RecyclerView.ViewHolder {
        val inflater = LayoutInflater.from(parent.context)
        return if (viewType == TYPE_HEADER) {
            HeaderHolder(inflater.inflate(R.layout.item_drawer_header, parent, false))
        } else {
            ChatHolder(inflater.inflate(R.layout.item_drawer_chat, parent, false))
        }
    }

    override fun onBindViewHolder(holder: RecyclerView.ViewHolder, position: Int) {
        when (val row = rows[position]) {
            is DrawerRow.Header -> (holder as HeaderHolder).bind(row)
            is DrawerRow.Chat -> (holder as ChatHolder).bind(row)
        }
    }

    private fun px(view: View, dp: Int): Int =
        (dp * view.resources.displayMetrics.density).toInt()

    inner class HeaderHolder(view: View) : RecyclerView.ViewHolder(view) {
        private val label: TextView = view.findViewById(R.id.label)

        fun bind(row: DrawerRow.Header) {
            label.text = row.label
            label.alpha = if (row.sub) 0.75f else 1f
            label.setPadding(px(itemView, if (row.sub) 28 else 18), px(itemView, 14), px(itemView, 18), px(itemView, 4))
        }
    }

    inner class ChatHolder(view: View) : RecyclerView.ViewHolder(view) {
        private val title: TextView = view.findViewById(R.id.title)
        private val date: TextView = view.findViewById(R.id.date)
        private val more: ImageView = view.findViewById(R.id.more)

        fun bind(row: DrawerRow.Chat) {
            val ref = row.ref
            title.text = ref.title.ifBlank { "Chat" }
            date.text = if (ref.updatedAt > 0) dateFormat.format(Date(ref.updatedAt * 1000L)) else ""
            itemView.setOnClickListener { onOpen(ref) }
            more.setOnClickListener { onMenu(ref, row.pinned) }
            itemView.setOnLongClickListener {
                onDelete(ref)
                true
            }
        }
    }

    companion object {
        private const val TYPE_HEADER = 0
        private const val TYPE_CHAT = 1
    }
}
