package dev.soraai.sora

import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.TextView
import androidx.recyclerview.widget.RecyclerView

class ChatAdapter : RecyclerView.Adapter<ChatAdapter.Holder>() {

    private val items = ArrayList<ChatMsg>()

    fun setAll(list: List<ChatMsg>) {
        items.clear()
        items.addAll(list)
        notifyDataSetChanged()
    }

    fun add(msg: ChatMsg) {
        items.add(msg)
        notifyItemInserted(items.size - 1)
    }

    fun replaceLast(msg: ChatMsg) {
        if (items.isEmpty()) return
        val last = items.size - 1
        items[last] = msg
        notifyItemChanged(last)
    }

    fun removeLast() {
        if (items.isEmpty()) return
        val last = items.size - 1
        items.removeAt(last)
        notifyItemRemoved(last)
    }

    fun snapshot(): List<ChatMsg> = items.toList()

    override fun getItemCount(): Int = items.size

    override fun getItemViewType(position: Int): Int =
        if (items[position].role == "user") TYPE_USER else TYPE_AI

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): Holder {
        val layout = if (viewType == TYPE_USER) R.layout.item_msg_user else R.layout.item_msg_ai
        return Holder(LayoutInflater.from(parent.context).inflate(layout, parent, false))
    }

    override fun onBindViewHolder(holder: Holder, position: Int) {
        val item = items[position]
        val text = holder.itemView.findViewById<TextView>(R.id.text)
        if (item.pending) {
            text.text = "…"
            text.alpha = 0.55f
        } else if (item.role == "user") {
            text.text = item.content
            text.alpha = 1f
        } else {
            text.text = Markdown.render(item.content)
            text.alpha = 1f
        }
    }

    class Holder(view: View) : RecyclerView.ViewHolder(view)

    companion object {
        private const val TYPE_USER = 0
        private const val TYPE_AI = 1
    }
}
