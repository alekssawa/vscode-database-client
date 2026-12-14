<template>
  <el-tooltip class="item" effect="dark" :content="getTip(column,scope.column)" placement="left-start">
    <div>
      <span>
        <span v-if="column && (column.nullable != 'YES')" style="color: #f94e4e; position: relative; top: .2em;">
          *
        </span>
        <span class="column-name">
          {{ scope.column.title }}<br />
        </span>
      </span>
      <span class="column-type" v-if="column">
        {{column.type}}
      </span>
    </div>
  </el-tooltip>
</template>

<script>
export default {
  props: ["scope", "result","index"],
  computed: {
    // look the column up by name: visible fields and table columns do not share the same order.
    column() {
      const columnList = this.result.columnList || [];
      return columnList.find((column) => column.name === this.scope.column.title);
    },
  },
  methods: {
    getTip(column, scopeColumn) {
      if (!column || !column.comment) return scopeColumn.title;
      return column.comment;
    },
  },
};
</script>

<style>
</style>
