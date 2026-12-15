# Verification

Every geometry-to-results [tutorial](/guide/tutorial-geometry-to-results) records what was checked against what when its case was generated and solved. This page collects those records in one table. Each row is an asserted check with its limit; a check that cannot fail is not counted as evidence, and other measured values stay on the tutorial's own page. These are tutorial checks with the tolerances shown, not formal solver certification.

The table is generated from each case's published `verification.json` (`tools/tutorials/verificationPage.mjs`; `test/verificationPage.test.ts` fails when it drifts). Re-running the solves after a submodule bump is still manual: see `doc/roadmap.md`.

<!-- verification:table:begin -->

| Case | Check | Measured | Limit | Kratos | Mesh |
|---|---|---|---|---|---|
| adaptive-l | `tip_deflection_relative_error` | 0.2948257 | ≤ 0.35 | 10.4.3 | 6437 nodes / 30850 cells |
| adaptive-l | `corner_refinement_factor` | 7.997179 | ≥ 2.5 | 10.4.3 | 6437 nodes / 30850 cells |
| adaptive-l | `deflection_change_ratio` | 0.1425697 | ≤ 1 | 10.4.3 | 6437 nodes / 30850 cells |
| adaptive-l | `peak_stress_growth_factor` | 2.427885 | ≥ 1 | 10.4.3 | 6437 nodes / 30850 cells |
| buoyancy-cavity | `nusselt_relative_error` | 0.09599487 | ≤ 0.25 | 10.4.3 | 1988 nodes / 3802 cells |
| buoyancy-cavity | `wall_heat_balance_relative` | 0.01651956 | ≤ 0.15 | 10.4.3 | 1988 nodes / 3802 cells |
| buoyancy-cavity | `temperature_overshoot_K` | 0.00001 | ≤ 2 | 10.4.3 | 1988 nodes / 3802 cells |
| buoyancy-cavity | `max_velocity_m_per_s` | 0.1043642 | ≥ 0.01 | 10.4.3 | 1988 nodes / 3802 cells |
| conjugate-channel | `coupling_unconverged_steps` | 0 | ≤ 0 | 10.4.3 | 2481 nodes / 9744 cells |
| conjugate-channel | `nan_coupling_residuals` | 0 | ≤ 0 | 10.4.3 | 2481 nodes / 9744 cells |
| conjugate-channel | `fluid_nonconvergences` | 0 | ≤ 0 | 10.4.3 | 2481 nodes / 9744 cells |
| conjugate-channel | `fluid_temperature_undershoot_K` | 6.45145 | ≤ 8 | 10.4.3 | 2481 nodes / 9744 cells |
| conjugate-channel | `fluid_max_temperature_K` | 329.1234 | ≥ 320 | 10.4.3 | 2481 nodes / 9744 cells |
| conjugate-channel | `solid_min_temperature_K` | 328.461 | ≥ 300 | 10.4.3 | 2481 nodes / 9744 cells |
| conjugate-channel | `solid_temperature_overshoot_K` | 0 | ≤ 0.5 | 10.4.3 | 2481 nodes / 9744 cells |
| conjugate-channel | `mass_flux_imbalance_relative` | 0 | ≤ 0.02 | 10.4.3 | 2481 nodes / 9744 cells |
| conjugate-channel | `inlet_reynolds_number` | 1000 | ≤ 2300 | 10.4.3 | 2481 nodes / 9744 cells |
| conjugate-channel | `outlet_bulk_rise_K` | 2.648993 | ≥ 0.5 | 10.4.3 | 2481 nodes / 9744 cells |
| cosim | `inlet_velocity_error_m_per_s` | 0 | ≤ 0.000001 | 10.4.3 | 561 nodes / 1436 cells |
| cosim | `outlet_pressure_error_Pa` | 0 | ≤ 0.000001 | 10.4.3 | 561 nodes / 1436 cells |
| cosim | `inlet_face_mean_m_per_s` | 0.01 | ≤ 0.02 | 10.4.3 | 561 nodes / 1436 cells |
| cosim | `ale_mass_balance_error` | 0.1955442 | ≤ 0.35 | 10.4.3 | 561 nodes / 1436 cells |
| cosim | `peak_structure_displacement_m` | 0.001555044 | ≥ 1e-7 | 10.4.3 | 561 nodes / 1436 cells |
| cosim | `peak_structure_displacement_limit_m` | 0.001555044 | ≤ 0.02 | 10.4.3 | 561 nodes / 1436 cells |
| eigen | `first_lateral_frequency_relative_error` | 0.03737617 | ≤ 0.1 | 10.4.3 | 1048 nodes / 3896 cells |
| eigen | `second_vertical_frequency_relative_error` | 0.004749856 | ≤ 0.1 | 10.4.3 | 1048 nodes / 3896 cells |
| eigen | `first_lateral_timoshenko_relative_error` | 0.06784586 | ≤ 0.1 | 10.4.3 | 1048 nodes / 3896 cells |
| eigen | `second_vertical_timoshenko_relative_error` | 0.0405649 | ≤ 0.1 | 10.4.3 | 1048 nodes / 3896 cells |
| eigen | `first_lateral_frequency_relative_error` | 0.2445564 | ≤ 0.3 | 10.4.3 | 130 nodes / 317 cells |
| eigen | `second_vertical_frequency_relative_error` | 0.1187712 | ≤ 0.3 | 10.4.3 | 130 nodes / 317 cells |
| eigen | `first_lateral_timoshenko_relative_error` | 0.2811114 | ≤ 0.3 | 10.4.3 | 130 nodes / 317 cells |
| eigen | `second_vertical_timoshenko_relative_error` | 0.16971 | ≤ 0.3 | 10.4.3 | 130 nodes / 317 cells |
| eigen | `first_lateral_frequency_relative_error` | 0.007640304 | ≤ 0.1 | 10.4.3 | 5721 nodes / 26718 cells |
| eigen | `second_vertical_frequency_relative_error` | 0.03348582 | ≤ 0.1 | 10.4.3 | 5721 nodes / 26718 cells |
| eigen | `first_lateral_timoshenko_relative_error` | 0.02150717 | ≤ 0.05 | 10.4.3 | 5721 nodes / 26718 cells |
| eigen | `second_vertical_timoshenko_relative_error` | 0.01052056 | ≤ 0.05 | 10.4.3 | 5721 nodes / 26718 cells |
| eigen-free-free | `rigid_modes_reported_count` | 0 | ≤ 0 | 10.4.3 | 1048 nodes / 3896 cells |
| eigen-free-free | `freefree_first_bending_relative_error` | 0.0797273 | ≤ 0.15 | 10.4.3 | 1048 nodes / 3896 cells |
| eigen-free-free | `freefree_second_bending_relative_error` | 0.06929567 | ≤ 0.15 | 10.4.3 | 1048 nodes / 3896 cells |
| eigen-free-free | `freefree_axial_relative_error` | 0.003950066 | ≤ 0.05 | 10.4.3 | 1048 nodes / 3896 cells |
| fluid | `inlet_velocity_error_m_per_s` | 0 | ≤ 0.000001 | 10.4.3 | 945 nodes / 1766 cells |
| fluid | `outlet_pressure_error_Pa` | 0 | ≤ 0.000001 | 10.4.3 | 945 nodes / 1766 cells |
| fluid | `flux_imbalance_m2_per_s` | 2.399739e-10 | ≤ 0.001 | 10.4.3 | 945 nodes / 1766 cells |
| fluid | `obstacle_no_slip_speed_m_per_s` | 0 | ≤ 0.00002 | 10.4.3 | 945 nodes / 1766 cells |
| fluid | `near_wake_velocity_deficit_m_per_s` | 0.1047505 | ≥ 0.025 | 10.4.3 | 945 nodes / 1766 cells |
| fluid | `pressure_range_Pa` | 16.51441 | ≥ 0.05 | 10.4.3 | 945 nodes / 1766 cells |
| fsi | `inlet_profile_error_m_per_s` | 2.573965e-9 | ≤ 0.000001 | 10.4.3 | 5632 nodes / 10569 cells |
| fsi | `outlet_pressure_error_Pa` | 0 | ≤ 0.000001 | 10.4.3 | 5632 nodes / 10569 cells |
| fsi | `ale_area_balance_error` | 0.001502732 | ≤ 0.02 | 10.4.3 | 5632 nodes / 10569 cells |
| fsi | `tip_ux_peak_m_minimum` | 0.0779333 | ≥ 0.03 | 10.4.3 | 5632 nodes / 10569 cells |
| fsi | `tip_ux_peak_vs_published_error_m` | 0.005066696 | ≤ 0.02 | 10.4.3 | 5632 nodes / 10569 cells |
| fsi | `tip_ux_final_vs_published_error_m` | 0.003946894 | ≤ 0.015 | 10.4.3 | 5632 nodes / 10569 cells |
| plate-hole | `peak_von_mises_relative_error` | 0.2336675 | ≤ 0.3 | 10.4.3 | 1769 nodes / 3361 cells |
| plate-hole | `peak_stress_radius_m` | 0.009987954 | ≤ 0.013 | 10.4.3 | 1769 nodes / 3361 cells |
| plate-hole | `peak_stress_min_radius_m` | 0.009987954 | ≥ 0.009 | 10.4.3 | 1769 nodes / 3361 cells |
| plate-hole | `symmetry_reaction_balance_relative_error` | 0.00966124 | ≤ 0.05 | 10.4.3 | 1769 nodes / 3361 cells |
| plate-hole | `symmetry_shear_reaction_residual_relative` | 0.006752466 | ≤ 0.02 | 10.4.3 | 1769 nodes / 3361 cells |
| plate-hole | `load_face_mean_ux_m` | 0.00002503313 | ≥ 0.000001 | 10.4.3 | 1769 nodes / 3361 cells |
| potential-flow | `potential_gradient_error_m_per_s` | 0.00003276014 | ≤ 0.001 | 10.4.3 | 150 nodes / 248 cells |
| rans | `inlet_velocity_error_m_per_s` | 0 | ≤ 0.000001 | 10.4.3 | 654 nodes / 1202 cells |
| rans | `outlet_pressure_error_Pa` | 0 | ≤ 0.000001 | 10.4.3 | 654 nodes / 1202 cells |
| rans | `flux_imbalance_m2_per_s` | 0.00002296767 | ≤ 0.001 | 10.4.3 | 654 nodes / 1202 cells |
| rans | `mean_wall_y_plus` | 32.82783 | ≥ 30 | 10.4.3 | 654 nodes / 1202 cells |
| rans | `mean_wall_y_plus_limit` | 32.82783 | ≤ 300 | 10.4.3 | 654 nodes / 1202 cells |
| rans | `turbulent_kinetic_energy_maximum` | 3.361962 | ≥ 0.000001 | 10.4.3 | 654 nodes / 1202 cells |
| rans | `turbulent_kinetic_energy_undershoot_ratio` | 0.0531492 | ≤ 0.1 | 10.4.3 | 654 nodes / 1202 cells |
| rans | `turbulent_viscosity_maximum` | 0.08800177 | ≥ 0 | 10.4.3 | 654 nodes / 1202 cells |
| rans | `turbulent_viscosity_minimum` | -9.399035e-13 | ≤ 1e-12 | 10.4.3 | 654 nodes / 1202 cells |
| rans | `drag_x_N_per_m` | 0.1275926 | ≥ 0 | 10.4.3 | 654 nodes / 1202 cells |
| rans | `drag_coefficient_minimum` | 1.766233 | ≥ 1.5 | 10.4.3 | 654 nodes / 1202 cells |
| rans | `drag_coefficient_maximum` | 1.766233 | ≤ 4.5 | 10.4.3 | 654 nodes / 1202 cells |
| rans | `drag_vs_momentum_relative_error` | 0.117391 | ≤ 0.15 | 10.4.3 | 654 nodes / 1202 cells |
| rans | `near_wake_velocity_deficit_m_per_s` | 1.33046 | ≥ 0.025 | 10.4.3 | 654 nodes / 1202 cells |
| rans | `pressure_range_Pa` | 1.419605 | ≥ 0.05 | 10.4.3 | 654 nodes / 1202 cells |
| shake-table | `eigenfrequency_2_relative_error` | 0 | ≤ 0.05 | 10.4.3 | 1048 nodes / 3896 cells |
| shake-table | `peak_frequency_relative_error` | 0.009257962 | ≤ 0.05 | 10.4.3 | 1048 nodes / 3896 cells |
| shake-table | `amplification_ratio_error` | 0.09133218 | ≤ 0.35 | 10.4.3 | 1048 nodes / 3896 cells |
| shake-table | `low_frequency_static_ratio_error` | 0.003972858 | ≤ 0.35 | 10.4.3 | 1048 nodes / 3896 cells |
| shallow-water | `depth_error_m` | 0 | ≤ 0.000001 | 10.4.3 | 150 nodes / 248 cells |
| shallow-water | `momentum_m2_per_s` | 2.925364e-15 | ≤ 0.000001 | 10.4.3 | 150 nodes / 248 cells |
| shallow-water | `water_volume_error_m3` | 8.881784e-16 | ≤ 0.000001 | 10.4.3 | 150 nodes / 248 cells |
| structural | `beam_displacement_relative_error` | 0.01786229 | ≤ 0.25 | 10.4.3 | 1048 nodes / 3896 cells |
| thermal | `linear_temperature_error_K` | 0.000019 | ≤ 0.001 | 10.4.3 | 263 nodes / 814 cells |
| thermal-convective | `convective_end_temperature_error_K` | 0.000009944598 | ≤ 0.5 | 10.4.3 | 1048 nodes / 3896 cells |
| thermal-convective | `convective_profile_error_K` | 0.00001953206 | ≤ 0.5 | 10.4.3 | 1048 nodes / 3896 cells |
| thermal-generation | `generation_peak_temperature_error_K` | 0.01531288 | ≤ 0.5 | 10.4.3 | 1048 nodes / 3896 cells |
| thermal-generation | `generation_profile_error_K` | 0.09023544 | ≤ 0.5 | 10.4.3 | 1048 nodes / 3896 cells |
| thermal-stress-bimetal | `bimetal_tip_deflection_relative_error` | 0.2091686 | ≤ 0.3 | 10.4.3 | 1362 nodes / 3811 cells |
| thermal-stress-bimetal | `bimetal_tip_downward_m` | 0.0007528107 | ≥ 0.0002 | 10.4.3 | 1362 nodes / 3811 cells |
| thermal-stress-clamped | `clamped_bar_stress_relative_error` | 0.09312403 | ≤ 0.15 | 10.4.3 | 1048 nodes / 3896 cells |
| thermal-stress-clamped | `clamped_bar_max_axial_displacement_m` | 6.130302e-7 | ≤ 0.000002 | 10.4.3 | 1048 nodes / 3896 cells |
| thermal-stress-free | `free_bar_expansion_relative_error` | 0.0345545 | ≤ 0.1 | 10.4.3 | 1048 nodes / 3896 cells |
| thermal-stress-free | `free_bar_interior_stress_MPa` | 0.1049208 | ≤ 2 | 10.4.3 | 1048 nodes / 3896 cells |
| two-fluids | `column_area_error_at_start` | 0.000008645698 | ≤ 0.01 | 10.4.3 | 2475 nodes / 4724 cells |
| two-fluids | `water_area_drift` | 0.005252038 | ≤ 0.02 | 10.4.3 | 2475 nodes / 4724 cells |
| two-fluids | `front_advance_m` | 1.148354 | ≥ 0.5 | 10.4.3 | 2475 nodes / 4724 cells |
| two-fluids | `peak_speed_m_per_s` | 4.875288 | ≤ 10 | 10.4.3 | 2475 nodes / 4724 cells |
| two-fluids | `outlet_pressure_error_Pa` | 0 | ≤ 0.000001 | 10.4.3 | 2475 nodes / 4724 cells |
| wind-tunnel | `wall_y_plus_ratio_limit` | 0.4721385 | ≤ 2.5 | 10.4.3 | 14840 nodes / 82804 cells |
| wind-tunnel | `wall_y_plus_ratio_minimum` | 0.4721385 | ≥ 0.4 | 10.4.3 | 14840 nodes / 82804 cells |
| wind-tunnel | `flux_imbalance_relative` | 0.003568199 | ≤ 0.05 | 10.4.3 | 14840 nodes / 82804 cells |
| wind-tunnel | `drag_x_N` | 6.774687 | ≥ 0 | 10.4.3 | 14840 nodes / 82804 cells |

<!-- verification:table:end -->

## Mesh-convergence evidence

<!-- verification:convergence:begin -->

The cantilever eigenfrequency cases (`eigen-coarse`, `eigen`, `eigen-fine`) solve the same geometry with the same solver settings family at three resolutions, so their characteristic size scales as elements^(−1/3). Errors below are measured against each record’s Timoshenko (first-order shear) reference — convergence toward that theory, not toward an exact solution — and with only three levels the asymptotic range is an assumption, stated rather than proven. Observed order and the fine-level grid-convergence index use the same unequal-ratio Richardson extrapolation as study refinement in run review (safety factor 1.25).

### Cantilever first lateral (mode 1)

| Level | Elements | Frequency (Hz) | Error vs Timoshenko |
|---|---|---|---|
| eigen-coarse | 317 | 12836.199 | 28.11 % |
| eigen | 3896 | 10699.368 | 6.78 % |
| eigen-fine | 26718 | 10235.074 | 2.15 % |

Observed order **1.66**, extrapolated frequency **9991.847 Hz**, fine-level GCI **2.97 %** (refinement ratios 2.31 coarse-to-base and 1.9 base-to-fine).

### Cantilever second vertical (mode 2)

| Level | Elements | Frequency (Hz) | Error vs Timoshenko |
|---|---|---|---|
| eigen-coarse | 317 | 14423.583 | 16.97 % |
| eigen | 3896 | 12831.107 | 4.06 % |
| eigen-fine | 26718 | 12460.633 | 1.05 % |

Observed order **1.58**, extrapolated frequency **12248.83 Hz**, fine-level GCI **2.12 %** (refinement ratios 2.31 coarse-to-base and 1.9 base-to-fine).

<!-- verification:convergence:end -->

## Closed-form sanity estimates in run review

For canonical setups recognised from a study's case settings (a prismatic cantilever under a tip or distributed load, a 1D steady thermal slab, fully developed Hagen–Poiseuille pipe or channel flow, or a cantilever's first bending mode), `app__run_review` and the exported review HTML include an order-of-magnitude `sanityEstimates` entry alongside the solved quantities, always labelled `estimate` with its formula, inputs and assumptions. Unlike the tutorial checks above, a sanity estimate never passes or fails a run; a solved-to-estimate ratio far from 1 emits an advisory warning suggesting checking units, loads and supports.

