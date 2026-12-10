// Picks the usual note format when the session type changes.
const st = document.getElementById('stype'), tm = document.getElementById('tmpl');
st.addEventListener('change', () => { tm.value = st.selectedOptions[0].dataset.t; });
if (!tm.dataset.touched) tm.value = st.selectedOptions[0].dataset.t;
